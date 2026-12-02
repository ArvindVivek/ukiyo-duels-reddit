// In-memory stand-ins for the server's ports (src/server/core/ports.ts): just enough Redis for the
// game's calls, a Reddit that records what it was asked to do, and a settable clock.
import type { Deps } from '../../src/server/core/game';
import type { Platform, RedisLike } from '../../src/server/core/ports';

export function fakeRedis(): RedisLike & { dump(): Map<string, unknown> } {
  const strings = new Map<string, string>();
  const hashes = new Map<string, Map<string, string>>();
  const zsets = new Map<string, Map<string, number>>();
  const hash = (k: string) => hashes.get(k) ?? hashes.set(k, new Map()).get(k)!;
  const zset = (k: string) => zsets.get(k) ?? zsets.set(k, new Map()).get(k)!;
  const sorted = (k: string) => [...zset(k)].map(([member, score]) => ({ member, score })).sort((a, b) => a.score - b.score);

  return {
    dump: () => new Map<string, unknown>([...strings, ...hashes, ...zsets]),
    async get(k) {
      return strings.get(k);
    },
    async set(k, v, o) {
      if (o?.nx && strings.has(k)) return '';
      strings.set(k, v);
      return 'OK';
    },
    async del(...keys) {
      for (const k of keys) [strings, hashes, zsets].forEach((m) => m.delete(k));
    },
    async expire() {},
    async zAdd(k, ...members) {
      let added = 0;
      for (const { member, score } of members) {
        if (!zset(k).has(member)) added++;
        zset(k).set(member, score);
      }
      return added;
    },
    async zRange(k, start, stop, o) {
      if (o?.by !== 'rank') throw new Error('fake zRange supports by: rank only');
      const all = sorted(k);
      if (o.reverse) all.reverse();
      const end = Number(stop) < 0 ? all.length + Number(stop) : Number(stop);
      return all.slice(Number(start), end + 1);
    },
    async zRank(k, m) {
      const i = sorted(k).findIndex((e) => e.member === m);
      return i < 0 ? undefined : i;
    },
    async zScore(k, m) {
      return zset(k).get(m);
    },
    async zCard(k) {
      return zset(k).size;
    },
    async hGet(k, f) {
      return hash(k).get(f);
    },
    async hMGet(k, fs) {
      return fs.map((f) => hash(k).get(f) ?? null);
    },
    async hSet(k, fv) {
      let added = 0;
      for (const [f, v] of Object.entries(fv)) {
        if (!hash(k).has(f)) added++;
        hash(k).set(f, v);
      }
      return added;
    },
    async hSetNX(k, f, v) {
      if (hash(k).has(f)) return 0;
      hash(k).set(f, v);
      return 1;
    },
    async hIncrBy(k, f, n) {
      const v = Number(hash(k).get(f) ?? 0) + n;
      hash(k).set(f, String(v));
      return v;
    },
    async hDel(k, fs) {
      return fs.filter((f) => hash(k).delete(f)).length;
    },
  };
}

export type Recorded = {
  posts: { title: string; date: string }[];
  threads: string[];
  replies: { thread: string; text: string }[];
  flair: { username: string; text: string }[];
};

export function fakePlatform(opts: { flairThrows?: boolean } = {}): Platform & { log: Recorded } {
  const log: Recorded = { posts: [], threads: [], replies: [], flair: [] };
  return {
    log,
    async createDailyPost({ title, date }) {
      log.posts.push({ title, date });
      return `t3_post${log.posts.length}`;
    },
    async createThread(postId) {
      log.threads.push(postId);
      return `t1_thread${log.threads.length}`;
    },
    async replyAsUser(thread, text) {
      log.replies.push({ thread, text });
      return `t1_reply${log.replies.length}`;
    },
    async setStreakFlair(username, text) {
      if (opts.flairThrows) throw new Error('flair service down');
      log.flair.push({ username, text });
    },
  };
}

/** Deps with a clock tests can move: `at('2026-12-03')` sets it to noon UTC that day. */
export function fakeDeps(date: string, opts: { flairThrows?: boolean } = {}) {
  let now = new Date(`${date}T12:00:00Z`);
  const platform = fakePlatform(opts);
  const deps: Deps = { redis: fakeRedis(), platform, now: () => now };
  return {
    deps,
    platform,
    at(d: string) {
      now = new Date(`${d}T12:00:00Z`);
    },
  };
}
