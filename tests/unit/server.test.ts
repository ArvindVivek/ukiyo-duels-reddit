import { describe, expect, it, vi } from 'vitest';
import type { TurnResponse } from '../../src/shared/api';
import { daySeed } from '../../src/shared/daily/day';
import { typicalDrafter } from '../../src/shared/daily/fair';
import { dayRival } from '../../src/shared/daily/rival';
import { phaseOf, pickCard, replayRun, rivalAction, startRun } from '../../src/shared/daily/run';
import { chooseAction } from '../../src/shared/engine/policy';
import { seededRng } from '../../src/shared/engine/rng';
import { ensureDailyPost, getRival, loadState, markTutorialDone, pick, share, turn, type Deps } from '../../src/server/core/game';
import { fakeDeps } from './fakes';

const D1 = '2026-12-01';
const D2 = '2026-12-02';
const user = (n: number) => ({ userId: `t2_u${n}`, username: `player${n}` });

/** Your three picks as a typical player makes them (the rival's picks happen in between). */
function typicalPicks(seed: string): number[] {
  const run = startRun(seed);
  while (phaseOf(run) === 'draft') pickCard(run, typicalDrafter(run.draft));
  return run.log.picks;
}

/** Plays a whole ranked run through the API the way a client would; returns the final response. */
async function playRanked(deps: Deps, v: { userId: string; username: string }, date: string, noise = 2.5) {
  const picks = typicalPicks(daySeed(date));
  for (const [round, choice] of picks.entries()) {
    const r = await pick(deps, v, { date, round, choice });
    expect(r.ok).toBe(true);
  }
  for (let t = 1; t <= 20; t++) {
    const state = await loadState(deps, date, v);
    const { run } = replayRun(daySeed(date), state.run!);
    const action = chooseAction(run.you!, run.rival!, seededRng(v.userId, t), noise);
    const r = (await turn(deps, v, { date, turn: t, action })) as TurnResponse;
    expect(r.ok).toBe(true);
    if (r.finish) return r;
  }
  throw new Error('fight did not end by the turn cap');
}

describe('draft validation', () => {
  it('needs a login, an open day and the next round', async () => {
    const { deps } = fakeDeps(D1);
    expect(await pick(deps, null, { date: D1, round: 0, choice: 0 })).toMatchObject({ ok: false, code: 'login' });
    expect(await pick(deps, user(1), { date: '2026-12-09', round: 0, choice: 0 })).toMatchObject({ code: 'bad' });
    expect(await pick(deps, user(1), { date: D1, round: 1, choice: 0 })).toMatchObject({ code: 'conflict' });
    // A pair has two cards: 2 is out of range now.
    expect(await pick(deps, user(1), { date: D1, round: 0, choice: 2 })).toMatchObject({ code: 'bad' });
    expect(await pick(deps, user(1), { date: D1, round: 0, choice: '1' })).toMatchObject({ code: 'bad' });
    expect(await pick(deps, user(1), { date: D1, round: 0, choice: 1 })).toMatchObject({ ok: true, log: { picks: [1] } });
    // A retry of the same round (double tap) is a conflict, not a second pick.
    expect(await pick(deps, user(1), { date: D1, round: 0, choice: 0 })).toMatchObject({ code: 'conflict' });
  });

  it('takes three picks, the rival picking in between, then refuses a fourth', async () => {
    const { deps } = fakeDeps(D1);
    const v = user(1);
    for (const round of [0, 1, 2]) expect(await pick(deps, v, { date: D1, round, choice: 0 })).toMatchObject({ ok: true });
    expect((await loadState(deps, D1, v)).run!.picks).toEqual([0, 0, 0]);
    expect(await pick(deps, v, { date: D1, round: 3, choice: 0 })).toMatchObject({ ok: false });
  });

  it('refuses moves before the draft is done', async () => {
    const { deps } = fakeDeps(D1);
    expect(await turn(deps, user(1), { date: D1, turn: 1, action: { kind: 'strike' } })).toMatchObject({ ok: false });
  });
});

describe('ranked duel', () => {
  it('rejects an illegal move and a malformed one, and keeps the log unchanged', async () => {
    const { deps } = fakeDeps(D1);
    const v = user(1);
    for (const [round, choice] of typicalPicks(daySeed(D1)).entries()) await pick(deps, v, { date: D1, round, choice });
    // Slot 9 does not exist in a six-card hand.
    expect(await turn(deps, v, { date: D1, turn: 1, action: { kind: 'card', slot: 9 } })).toMatchObject({ code: 'bad' });
    expect(await turn(deps, v, { date: D1, turn: 1, action: { kind: 'nuke' } })).toMatchObject({ code: 'bad' });
    expect(await turn(deps, v, { date: D1, turn: 2, action: { kind: 'guard' } })).toMatchObject({ code: 'conflict' });
    expect((await loadState(deps, D1, v)).run!.actions).toEqual([]);
  });

  it('allows one ranked attempt per user per day', async () => {
    const { deps } = fakeDeps(D1);
    const v = user(1);
    const r = await playRanked(deps, v, D1);
    const n = (await loadState(deps, D1, v)).run!.actions.length;
    expect(await turn(deps, v, { date: D1, turn: n + 1, action: { kind: 'guard' } })).toMatchObject({ code: 'done' });
    expect(await pick(deps, v, { date: D1, round: 0, choice: 0 })).toMatchObject({ code: 'conflict' });
    const state = await loadState(deps, D1, v);
    expect(state.players).toBe(1);
    expect(state.finish?.score.total).toBe(r.finish!.score.total);
  });

  it('serves the same rival move the client can replay (server is the referee)', async () => {
    const { deps } = fakeDeps(D1);
    const v = user(1);
    for (const [round, choice] of typicalPicks(daySeed(D1)).entries()) await pick(deps, v, { date: D1, round, choice });
    const r = (await turn(deps, v, { date: D1, turn: 1, action: { kind: 'guard' } })) as TurnResponse;
    // The client replays the log up to the turn and asks the shared policy for the rival's move.
    const { run } = replayRun(daySeed(D1), { picks: r.log.picks, actions: [] });
    expect(rivalAction(run)).toEqual(r.rival);
  });
});

describe('leaderboard', () => {
  it('orders by score, ties going to the earlier finish, and reports rank of total', async () => {
    const { deps } = fakeDeps(D1);
    const finishes = [];
    for (let i = 1; i <= 6; i++) finishes.push({ v: user(i), r: await playRanked(deps, user(i), D1) });
    const state = await loadState(deps, D1, user(1));
    expect(state.players).toBe(6);
    const scores = state.board.map((b) => b.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(state.board.map((b) => b.rank)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(state.board.filter((b) => b.me)).toHaveLength(1);
    for (const { v, r } of finishes) {
      const row = state.board.find((b) => b.name === v.username)!;
      expect(row.score).toBe(r.finish!.score.total);
      expect(r.finish!.of).toBeLessThanOrEqual(6);
    }
    // Same score: whoever finished first ranks higher.
    const byScore = new Map<number, string[]>();
    for (const b of state.board) byScore.set(b.score, [...(byScore.get(b.score) ?? []), b.name]);
    for (const names of byScore.values()) expect(names).toEqual([...names].sort());
  });
});

describe('streaks and flair', () => {
  it('counts consecutive days, resets after a gap, and sets flair', async () => {
    const { deps, platform, at } = fakeDeps(D1);
    const v = user(1);
    expect((await playRanked(deps, v, D1)).finish!.streak).toBe(1);
    at(D2);
    expect((await playRanked(deps, v, D2)).finish!.streak).toBe(2);
    expect(platform.log.flair.map((f) => f.text)).toEqual(['1-day streak', '2-day streak']);
    at('2026-12-04');
    expect((await loadState(deps, '2026-12-04', v)).me.streak).toBe(0);
    expect((await playRanked(deps, v, '2026-12-04')).finish!.streak).toBe(1);
    expect((await loadState(deps, '2026-12-04', v)).me.best).toBe(2);
  });

  it('playing an older day neither moves the streak nor sets flair', async () => {
    const { deps, platform, at } = fakeDeps(D2);
    at('2026-12-03');
    const r = await playRanked(deps, user(1), D2);
    expect(r.finish!.streak).toBe(0);
    expect(platform.log.flair).toEqual([]);
  });

  it('a flair failure never loses the run', async () => {
    const { deps } = fakeDeps(D1, { flairThrows: true });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await playRanked(deps, user(1), D1);
    expect(r.finish!.streak).toBe(1);
    expect((await loadState(deps, D1, user(1))).players).toBe(1);
    spy.mockRestore();
  });
});

describe('the rival', () => {
  it('is the day\'s fighter, whatever has been played', async () => {
    const { deps } = fakeDeps(D1);
    expect(getRival(D1)).toEqual(dayRival(daySeed(D1)));
    await playRanked(deps, user(1), D1);
    expect((await loadState(deps, D1, user(1))).rival).toEqual(dayRival(daySeed(D1)));
    expect((await loadState(deps, D2, null)).rival).toEqual(dayRival(daySeed(D2)));
  });
});

describe('tutorial', () => {
  it('is not done at first, is stored per user once marked, and needs a login', async () => {
    const { deps } = fakeDeps(D1);
    expect((await loadState(deps, D1, user(1))).me.tutorialDone).toBe(false);
    expect((await loadState(deps, D1, null)).me.tutorialDone).toBe(false);
    expect(await markTutorialDone(deps, null)).toMatchObject({ ok: false, code: 'login' });
    expect(await markTutorialDone(deps, user(1))).toEqual({ ok: true });
    expect(await markTutorialDone(deps, user(1))).toEqual({ ok: true });
    expect((await loadState(deps, D1, user(1))).me.tutorialDone).toBe(true);
    expect((await loadState(deps, D2, user(1))).me.tutorialDone).toBe(true);
    expect((await loadState(deps, D1, user(2))).me.tutorialDone).toBe(false);
  });
});

describe('daily post', () => {
  it('is created once per day however often it is asked for', async () => {
    const { deps, platform, at } = fakeDeps(D1);
    const first = await ensureDailyPost(deps, D1);
    expect(first).toEqual({ postId: 't3_post1', created: true });
    expect(await ensureDailyPost(deps, D1)).toEqual({ postId: 't3_post1', created: false });
    const [a, b] = await Promise.all([ensureDailyPost(deps, D2), ensureDailyPost(deps, D2)]);
    expect(platform.log.posts.map((p) => p.date)).toEqual([D1, D2]);
    expect([a, b].filter((p) => p?.created)).toHaveLength(1);
    expect(platform.log.threads).toEqual(['t3_post1', 't3_post2']);
    expect(platform.log.posts[0].title).toMatch(/^Ukiyo Duels, Day 1: can you beat the /);
    at(D2);
    expect((await loadState(deps, D1, null)).isToday).toBe(false);
  });

  it('a stale lock from a crashed attempt is taken over after two minutes', async () => {
    const { deps, platform } = fakeDeps(D1);
    await deps.redis.hSet(`day:${D1}`, { lock: String(deps.now().getTime() - 3 * 60_000) });
    expect(await ensureDailyPost(deps, D1)).toMatchObject({ created: true });
    expect(platform.log.posts).toHaveLength(1);
  });
});

describe('share to comments', () => {
  it('needs a finished run, posts once under the results thread', async () => {
    const { deps, platform } = fakeDeps(D1);
    await ensureDailyPost(deps, D1);
    const v = user(1);
    expect(await share(deps, v, { date: D1 }, 't3_post1')).toMatchObject({ code: 'bad' });
    await playRanked(deps, v, D1);
    const r = await share(deps, v, { date: D1 }, 't3_post1');
    expect(r).toMatchObject({ ok: true });
    expect(await share(deps, v, { date: D1 }, 't3_post1')).toMatchObject({ ok: true });
    expect(platform.log.replies).toHaveLength(1);
    expect(platform.log.replies[0].thread).toBe('t1_thread1');
    expect(platform.log.replies[0].text).toMatch(/^u\/\S+ (beat|lost to) the .+ Score [\d,]+\. Day 1$/);
    expect((await loadState(deps, D1, v)).finish?.shared).toBe(true);
  });
});
