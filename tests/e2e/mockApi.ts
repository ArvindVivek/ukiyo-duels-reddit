// A stand-in for the Devvit server: the same shared rules (src/shared/daily) behind page.route, so
// the client plays a real, server-checked run without Reddit.
import type { Page, Route } from '@playwright/test';
import type { BoardRow, DayState, Finish } from '../../src/shared/api';
import { daySeed, dayNumber } from '../../src/shared/daily/day';
import { dayRival } from '../../src/shared/daily/rival';
import { pickCard, playTurn, startRun, YOUR_PICKS, type Run } from '../../src/shared/daily/run';
import { scoreRun } from '../../src/shared/daily/score';
import { shareText } from '../../src/shared/daily/share';

const DEFAULT_DATE = '2026-12-07';

const NAMES = ['kintsugi_kat', 'paper_lantern', 'roninrun', 'mochi_mauler', 'tidepool_tea', 'inkstone', 'koi_counter', 'ash_and_ember', 'sleepy_shogun', 'foxfire88'];

/** A plausible top 10 (8 wins, then 2 losses scored as 10 per damage), with the player at #3 when given. */
export function board(me: { name: string; score: number; won: boolean; turns: number; hpLeft: number } | null = null): BoardRow[] {
  const rows = NAMES.map((name, i) => ({ rank: i + 1, name, score: i < 8 ? 2210 - i * 97 : 340 - i * 10, won: i < 8, turns: 6 + i, hpLeft: i < 8 ? 20 - i : 0, me: false }));
  if (me) rows.splice(2, 1, { rank: 3, ...me, me: true });
  return rows;
}

/** The board when the player is the first of the day: only their own row, if they have finished. */
function soloBoard(me: { name: string; score: number; won: boolean; turns: number; hpLeft: number } | null = null): BoardRow[] {
  return me ? [{ rank: 1, ...me, me: true }] : [];
}

export type MockOptions = {
  loggedIn?: boolean;
  finished?: boolean | 'win' | 'loss';
  streak?: number;
  tutorialDone?: boolean;
  /** Another day than DATE (the promo video plays the real Day 8). */
  date?: string;
  username?: string;
  /** The first player of the day: no one else on the board, so no invented players (the promo video). */
  alone?: boolean;
  best?: number;
};

export async function mockApi(page: Page, opts: MockOptions = {}) {
  const { loggedIn = true, streak = 4, date: DATE = DEFAULT_DATE, username = 'you_player', alone = false } = opts;
  const rank = alone ? 1 : 3;
  const of = alone ? 1 : 41;
  // The server remembers "tutorial done" once /api/tutorial-done is posted, as the real one does.
  let tutorialDone = opts.tutorialDone ?? true;
  let tutorialPosts = 0;
  const seed = daySeed(DATE);
  const rival = dayRival(seed);
  let run: Run = startRun(seed);
  let finish: Finish | null = null;

  if (opts.finished) {
    // A finished run: one of the eight ways to keep your three cards, then either Attack every turn
    // or play the first ready card (Attack when none is). 'win' or 'loss' looks for a run that ends
    // that way; true takes the first.
    const want = opts.finished === true ? null : opts.finished === 'win';
    search: for (const useCards of [false, true]) {
      for (let way = 0; way < 8; way++) {
        run = startRun(seed);
        for (let i = 0; i < YOUR_PICKS; i++) pickCard(run, (way >> i) & 1);
        while (!run.result) {
          let played = false;
          for (let slot = 0; useCards && !played && slot < 6; slot++) played = !('error' in playTurn(run, { kind: 'card', slot }));
          if (!played) playTurn(run, { kind: 'strike' });
        }
        if (want === null || run.result.won === want) break search;
      }
    }
    finish = { score: scoreRun(run.result!), rank, of, streak, shared: false };
  }

  const state = (): DayState => ({
    date: DATE,
    dayNumber: dayNumber(DATE),
    isToday: true,
    seed,
    rival,
    me: { loggedIn, username: loggedIn ? username : null, streak, best: opts.best ?? 9, tutorialDone },
    run: loggedIn && (run.log.picks.length || finish) ? run.log : null,
    finish,
    board: (alone ? soloBoard : board)(finish && run.result ? { name: username, score: finish.score.total, won: run.result.won, turns: run.result.turns, hpLeft: run.result.hpLeft } : null),
    players: alone ? (finish ? 1 : 0) : finish ? 41 : 40,
  });

  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

  await page.route('**/api/state', (route) => json(route, state()));
  await page.route('**/api/pick', async (route) => {
    const body = route.request().postDataJSON() as { round: number; choice: number };
    if (!loggedIn) return json(route, { ok: false, code: 'login', error: 'login' }, 401);
    if (body.round !== run.log.picks.length) return json(route, { ok: false, code: 'conflict', error: 'round' }, 409);
    const error = pickCard(run, body.choice);
    if (error) return json(route, { ok: false, code: 'bad', error }, 400);
    return json(route, { ok: true, log: run.log });
  });
  await page.route('**/api/turn', async (route) => {
    const body = route.request().postDataJSON() as { turn: number; action: never };
    if (body.turn !== run.turn) return json(route, { ok: false, code: 'conflict', error: 'turn' }, 409);
    const r = playTurn(run, body.action);
    if ('error' in r) return json(route, { ok: false, code: 'bad', error: r.error }, 400);
    if (run.result) finish = { score: scoreRun(run.result), rank, of, streak: streak + 1, shared: false };
    return json(route, { ok: true, log: run.log, rival: r.rival, finish });
  });
  await page.route('**/api/tutorial-done', (route) => {
    tutorialDone = true;
    tutorialPosts++;
    return json(route, { ok: true });
  });
  await page.route('**/api/share', async (route) => {
    if (!finish || !run.result) return json(route, { ok: false, code: 'bad', error: 'no run' }, 400);
    finish = { ...finish, shared: true };
    return json(route, { ok: true, text: shareText(rival, run.result, finish.score.total, DATE, username) });
  });

  return {
    /** How many times the client posted "tutorial done". */
    tutorialPosts: () => tutorialPosts,
    reset: () => {
      run = startRun(seed);
      finish = null;
    },
  };
}
