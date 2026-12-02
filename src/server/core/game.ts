// The daily game's server logic, free of Hono and of the Devvit globals so tests can drive it with
// fakes. Every ranked step is validated by replaying the stored log with the shared rules.
//
// Redis keys (all per day; user data expires after USER_TTL, see README "Data"):
//   day:<date>          hash   rival (JSON, frozen once set), post, thread, lock, seq
//   board:<date>        zset   userId -> score * 1e6 - seq (earlier finish wins a tie)
//   entry:<date>        hash   userId -> Entry JSON (name, hand, result, score)
//   run:<date>:<userId> string RunRecord JSON (the log: picks and moves)
//   user:<userId>       string StreakRecord JSON
import type { ApiError, BoardRow, DayState, Finish, PickResponse, ShareResponse, TurnResponse } from '../../shared/api';
import { addDays, dayNumber, daySeed, isDate, utcDate } from '../../shared/daily/day';
import { communityRival, fallbackRival, parseRival, type Rival } from '../../shared/daily/rival';
import { isAction, pickedHand, playTurn, pickCard, replayRun, type RunLog, type RunResult, isRunLog } from '../../shared/daily/run';
import { scoreRun } from '../../shared/daily/score';
import { postTitle, shareText } from '../../shared/daily/share';
import { advanceStreak, liveStreak, streakFlair, type StreakRecord } from '../../shared/daily/streak';
import { isFair, typicalRuns, winRate } from '../../shared/daily/fair';
import { COMMUNITY_CANDIDATES } from '../../shared/daily/tuning';
import { getItem } from '../../shared/engine/items';
import { HAND_SLOTS } from '../../shared/engine/types';
import type { Clock, Platform, RedisLike } from './ports';

export type Deps = { redis: RedisLike; platform: Platform; now: Clock };
export type Viewer = { userId: string; username: string } | null;

const DAY_S = 86_400;
/** Per-user records live 30 days, Reddit's recommended window for deleting user data. */
const USER_TTL = 30 * DAY_S;
/** The day hash (rival, post id) and streak records live a few days longer than a 30-day streak window needs. */
const DAY_TTL = 35 * DAY_S;
/** Oldest post day still playable: older days' boards have expired. */
const MAX_AGE_DAYS = 30;
/** Ties on the board: score * TIE + (TIE - seq), so an earlier finish ranks higher. */
const TIE = 1_000_000;
/** The post-creation lock outlives a crashed attempt for this long, then a retry may take it. */
const LOCK_MS = 2 * 60_000;

const k = {
  day: (d: string) => `day:${d}`,
  board: (d: string) => `board:${d}`,
  entry: (d: string) => `entry:${d}`,
  run: (d: string, u: string) => `run:${d}:${u}`,
  user: (u: string) => `user:${u}`,
};

type Entry = RunResult & { name: string; hand: string[]; score: number };
type RunRecord = { log: RunLog; shared?: boolean };

const fail = (code: ApiError['code'], error: string): ApiError => ({ ok: false, code, error });

function parse<T>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function today(deps: Deps): string {
  return utcDate(deps.now());
}

/** A day that has a post: not in the future, not older than the data we keep. */
export function playableDate(deps: Deps, date: unknown): date is string {
  if (!isDate(date)) return false;
  const t = today(deps);
  return date <= t && date >= addDays(t, -MAX_AGE_DAYS);
}

// ---- the rival -------------------------------------------------------------------------------

/**
 * The day's rival, frozen the first time anyone asks (normally the midnight post job). It is the
 * best-scoring win of the day before, or the house hand when nobody won (or on Day 1).
 */
export async function getRival(deps: Deps, date: string): Promise<Rival> {
  const { redis } = deps;
  const stored = parseRival(parse(await redis.hGet(k.day(date), 'rival')));
  if (stored) return stored;
  const seed = daySeed(date);
  const prev = addDays(date, -1);
  let rival = fallbackRival(seed);
  // Yesterday's winning hands, best first; crown the first one a typical player can still beat
  // today (the same rule the balance sim chains over a year), else keep the house hand.
  const top = await redis.zRange(k.board(prev), 0, COMMUNITY_CANDIDATES - 1, { by: 'rank', reverse: true });
  for (const { member } of top) {
    const e = parse<Entry>(await redis.hGet(k.entry(prev), member));
    if (!e?.won || e.hand.length !== HAND_SLOTS || !e.hand.every((id) => getItem(id))) continue;
    if (!isFair(winRate(typicalRuns(seed, e.hand)))) continue;
    rival = communityRival(seed, e.hand, e.name, prev);
    break;
  }
  await redis.hSetNX(k.day(date), 'rival', JSON.stringify(rival));
  await redis.expire(k.day(date), DAY_TTL);
  // Whoever wrote first wins; read it back so every caller agrees.
  return parseRival(parse(await redis.hGet(k.day(date), 'rival'))) ?? rival;
}

// ---- reading a day -----------------------------------------------------------------------------

async function readStreak(deps: Deps, userId: string): Promise<StreakRecord | null> {
  return parse<StreakRecord>(await deps.redis.get(k.user(userId)));
}

async function rankOf(deps: Deps, date: string, userId: string): Promise<{ rank: number; of: number } | null> {
  const [r, of] = await Promise.all([deps.redis.zRank(k.board(date), userId), deps.redis.zCard(k.board(date))]);
  return r === undefined ? null : { rank: of - r, of };
}

async function finishOf(deps: Deps, date: string, userId: string, rec: RunRecord): Promise<Finish | null> {
  const entry = parse<Entry>(await deps.redis.hGet(k.entry(date), userId));
  const place = await rankOf(deps, date, userId);
  if (!entry || !place) return null;
  const streak = date === today(deps) ? liveStreak(await readStreak(deps, userId), today(deps)) : 0;
  return { score: scoreRun(entry), rank: place.rank, of: place.of, streak, shared: rec.shared === true };
}

export async function topBoard(deps: Deps, date: string, userId: string | null, n = 10): Promise<BoardRow[]> {
  const top = await deps.redis.zRange(k.board(date), 0, n - 1, { by: 'rank', reverse: true });
  if (top.length === 0) return [];
  const entries = await deps.redis.hMGet(
    k.entry(date),
    top.map((t) => t.member),
  );
  return top.flatMap((t, i) => {
    const e = parse<Entry>(entries[i]);
    if (!e) return [];
    return [{ rank: i + 1, name: e.name, score: e.score, won: e.won, turns: e.turns, hpLeft: e.hpLeft, me: t.member === userId }];
  });
}

export async function loadState(deps: Deps, date: string, viewer: Viewer): Promise<DayState> {
  const rival = await getRival(deps, date);
  const [board, players] = await Promise.all([
    topBoard(deps, date, viewer?.userId ?? null),
    deps.redis.zCard(k.board(date)),
  ]);
  const base: DayState = {
    date,
    dayNumber: dayNumber(date),
    isToday: date === today(deps),
    seed: daySeed(date),
    rival,
    me: { loggedIn: !!viewer, username: viewer?.username ?? null, streak: 0, best: 0 },
    run: null,
    finish: null,
    board,
    players,
  };
  if (!viewer) return base;
  const [streak, rec] = await Promise.all([
    readStreak(deps, viewer.userId),
    deps.redis.get(k.run(date, viewer.userId)).then((r) => parse<RunRecord>(r)),
  ]);
  base.me.streak = liveStreak(streak, today(deps));
  base.me.best = streak?.best ?? 0;
  if (rec && isRunLog(rec.log)) {
    base.run = rec.log;
    base.finish = await finishOf(deps, date, viewer.userId, rec);
  }
  return base;
}

// ---- ranked steps ------------------------------------------------------------------------------

async function loadRun(deps: Deps, date: string, userId: string): Promise<RunRecord> {
  const rec = parse<RunRecord>(await deps.redis.get(k.run(date, userId)));
  return rec && isRunLog(rec.log) ? rec : { log: { picks: [], actions: [] } };
}

async function saveRun(deps: Deps, date: string, userId: string, rec: RunRecord): Promise<void> {
  await deps.redis.set(k.run(date, userId), JSON.stringify(rec));
  await deps.redis.expire(k.run(date, userId), USER_TTL);
}

export async function pick(
  deps: Deps,
  viewer: Viewer,
  body: { date?: unknown; round?: unknown; choice?: unknown },
): Promise<PickResponse | ApiError> {
  if (!viewer) return fail('login', 'Log in to play the ranked duel.');
  if (!playableDate(deps, body.date)) return fail('bad', 'That day is not open.');
  const date = body.date;
  if (typeof body.round !== 'number' || typeof body.choice !== 'number') return fail('bad', 'Bad pick.');
  const rec = await loadRun(deps, date, viewer.userId);
  if (body.round !== rec.log.picks.length) return fail('conflict', 'That round is already picked.');
  const rival = await getRival(deps, date);
  const { run, error } = replayRun(daySeed(date), rival.hand, rec.log);
  if (error) return fail('server', `stored run does not replay: ${error}`);
  const err = pickCard(run, body.choice);
  if (err) return fail('bad', err);
  await saveRun(deps, date, viewer.userId, { ...rec, log: run.log });
  return { ok: true, log: run.log };
}

export async function turn(
  deps: Deps,
  viewer: Viewer,
  body: { date?: unknown; turn?: unknown; action?: unknown },
): Promise<TurnResponse | ApiError> {
  if (!viewer) return fail('login', 'Log in to play the ranked duel.');
  if (!playableDate(deps, body.date)) return fail('bad', 'That day is not open.');
  const date = body.date;
  if (!isAction(body.action) || typeof body.turn !== 'number') return fail('bad', 'Bad move.');
  const rec = await loadRun(deps, date, viewer.userId);
  if (body.turn !== rec.log.actions.length + 1) return fail('conflict', 'That turn is already played.');
  const rival = await getRival(deps, date);
  const { run, error } = replayRun(daySeed(date), rival.hand, rec.log);
  if (error) return fail('server', `stored run does not replay: ${error}`);
  if (run.result) return fail('done', 'Today\'s duel is already over.');
  const r = playTurn(run, body.action);
  if ('error' in r) return fail('bad', r.error);
  await saveRun(deps, date, viewer.userId, { ...rec, log: run.log });
  let finish: Finish | null = null;
  if (run.result) finish = await finishRun(deps, date, viewer, pickedHand(run), run.result, rec);
  return { ok: true, log: run.log, rival: r.rival, finish };
}

async function finishRun(
  deps: Deps,
  date: string,
  viewer: { userId: string; username: string },
  hand: string[],
  result: RunResult,
  rec: RunRecord,
): Promise<Finish> {
  const { redis } = deps;
  const score = scoreRun(result);
  if ((await redis.zScore(k.board(date), viewer.userId)) === undefined) {
    const seq = await redis.hIncrBy(k.day(date), 'seq', 1);
    const entry: Entry = { ...result, name: viewer.username, hand, score: score.total };
    await redis.hSet(k.entry(date), { [viewer.userId]: JSON.stringify(entry) });
    await redis.zAdd(k.board(date), { member: viewer.userId, score: score.total * TIE + (TIE - seq) });
    await Promise.all([redis.expire(k.entry(date), USER_TTL), redis.expire(k.board(date), USER_TTL)]);
  }
  let streak = 0;
  if (date === today(deps)) {
    const next = advanceStreak(await readStreak(deps, viewer.userId), date);
    await redis.set(k.user(viewer.userId), JSON.stringify(next));
    await redis.expire(k.user(viewer.userId), DAY_TTL);
    streak = next.streak;
    try {
      await deps.platform.setStreakFlair(viewer.username, streakFlair(streak));
    } catch (e) {
      console.error('flair failed (run still saved)', e);
    }
  }
  const place = (await rankOf(deps, date, viewer.userId)) ?? { rank: 1, of: 1 };
  return { score, rank: place.rank, of: place.of, streak, shared: rec.shared === true };
}

// ---- sharing -----------------------------------------------------------------------------------

const THREAD_TEXT =
  'Results thread. Finish today\'s duel and tap "Share to comments" to post your score here.';

export async function share(
  deps: Deps,
  viewer: Viewer,
  body: { date?: unknown },
  postId: string | null,
): Promise<ShareResponse | ApiError> {
  if (!viewer) return fail('login', 'Log in to share your score.');
  if (!playableDate(deps, body.date)) return fail('bad', 'That day is not open.');
  const date = body.date;
  const rec = await loadRun(deps, date, viewer.userId);
  const entry = parse<Entry>(await deps.redis.hGet(k.entry(date), viewer.userId));
  if (!entry) return fail('bad', 'Finish the duel first.');
  const text = shareText(await getRival(deps, date), entry, entry.score, date, viewer.username);
  if (rec.shared) return { ok: true, text };
  let thread = await deps.redis.hGet(k.day(date), 'thread');
  if (!thread) {
    const post = (await deps.redis.hGet(k.day(date), 'post')) ?? postId;
    if (!post) return fail('server', 'no post to comment on');
    thread = await deps.platform.createThread(post, THREAD_TEXT);
    await deps.redis.hSet(k.day(date), { thread });
  }
  await deps.platform.replyAsUser(thread, text);
  await saveRun(deps, date, viewer.userId, { ...rec, shared: true });
  return { ok: true, text };
}

// ---- the daily post ----------------------------------------------------------------------------

export type DailyPost = { postId: string; created: boolean } | null;

/**
 * Creates the day's post once, however many times the cron, the install trigger or a moderator
 * asks (triggers can fire more than once). Returns null when another call holds the lock.
 */
export async function ensureDailyPost(deps: Deps, date: string): Promise<DailyPost> {
  const { redis } = deps;
  const existing = await redis.hGet(k.day(date), 'post');
  if (existing) return { postId: existing, created: false };
  const now = deps.now().getTime();
  if (!(await redis.hSetNX(k.day(date), 'lock', String(now)))) {
    const held = Number(await redis.hGet(k.day(date), 'lock'));
    if (now - held < LOCK_MS) return null;
    await redis.hSet(k.day(date), { lock: String(now) });
  }
  try {
    const rival = await getRival(deps, date);
    const postId = await deps.platform.createDailyPost({
      title: postTitle(rival, date),
      date,
      textFallback: `${postTitle(rival, date)} Draft six cards and duel today's rival. Open this post in the Reddit app or on reddit.com to play.`,
    });
    await redis.hSet(k.day(date), { post: postId });
    await redis.expire(k.day(date), DAY_TTL);
    try {
      const thread = await deps.platform.createThread(postId, THREAD_TEXT);
      await redis.hSet(k.day(date), { thread });
    } catch (e) {
      console.error('results thread failed (post is up)', e);
    }
    return { postId, created: true };
  } finally {
    await redis.hDel(k.day(date), ['lock']);
  }
}
