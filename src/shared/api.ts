// The client-server contract for /api/*. The server is authoritative; the client replays the same
// run log with the shared rules (src/shared/daily/run.ts) to draw the state it was sent.
import type { Rival } from './daily/rival';
import type { RunLog } from './daily/run';
import type { Score } from './daily/score';
import type { BattleAction } from './engine/turns';

export type BoardRow = {
  rank: number;
  name: string;
  score: number;
  won: boolean;
  turns: number;
  hpLeft: number;
  me: boolean;
};

export type Finish = {
  score: Score;
  rank: number;
  of: number;
  /** The live streak after this run (0 for an older day's post). */
  streak: number;
  shared: boolean;
};

export type DayState = {
  date: string;
  dayNumber: number;
  /** True when this post's day is today (UTC): only today's run moves a streak. */
  isToday: boolean;
  seed: string;
  rival: Rival;
  me: {
    loggedIn: boolean;
    username: string | null;
    streak: number;
    best: number;
    /** The player finished or skipped the tutorial (always false logged out: the client uses localStorage). */
    tutorialDone: boolean;
  };
  /** This user's ranked run so far on this day; null if not started (or logged out). */
  run: RunLog | null;
  finish: Finish | null;
  board: BoardRow[];
  /** Finished ranked runs on this day. */
  players: number;
};

export type PickRequest = { date: string; round: number; choice: number };
export type TurnRequest = { date: string; turn: number; action: BattleAction };
export type ShareRequest = { date: string };

export type PickResponse = { ok: true; log: RunLog };
export type TurnResponse = { ok: true; log: RunLog; rival: BattleAction; finish: Finish | null };
export type ShareResponse = { ok: true; text: string };
/** POST /api/tutorial-done, body `{}`. */
export type OkResponse = { ok: true };
export type ApiError = { ok: false; error: string; code: 'login' | 'bad' | 'conflict' | 'done' | 'server' };
