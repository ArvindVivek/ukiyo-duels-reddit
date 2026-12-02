// The run controller. The client keeps a local mirror of the run (the same shared rules the server
// uses) so taps answer at once; in a ranked run every pick and move is also sent to the server,
// which is the judge. If the two ever disagree, the mirror is rebuilt from the server's log.
// Guest runs (logged out) and practice rematches are local only and never saved.
import { useState, useSyncExternalStore } from 'react';
import type { BattleAction, TurnOutcome } from '../shared/engine/turns';
import type { DayState, Finish } from '../shared/api';
import {
  currentOffer,
  dailyFightSeed,
  phaseOf,
  pickCard,
  playTurn,
  replayRun,
  RIVAL,
  startRun,
  YOU,
  type Phase,
  type Run,
  type RunLog,
} from '../shared/daily/run';
import { api, FRIENDLY, isFail } from './api';

export type Mode = 'ranked' | 'guest' | 'practice';

export type Played = { outcome: TurnOutcome; before: Record<string, number> };

export type Snapshot = {
  run: Run;
  mode: Mode;
  phase: Phase;
  /** The server's verdict on a ranked run (rank, streak); null until it arrives. */
  finish: Finish | null;
  /** A ranked call is in flight. */
  busy: boolean;
};

function randomSeed(tag: string): string {
  const bytes = new Uint32Array(2);
  crypto.getRandomValues(bytes);
  return `ukiyo-${tag}:${bytes[0].toString(36)}${bytes[1].toString(36)}`;
}

function rebuild(day: DayState, log: RunLog): Run {
  const { run, error } = replayRun(day.seed, day.rival.hand, log);
  if (error) console.error(`ukiyo: server log did not replay: ${error}`);
  return run;
}

function hpOf(run: Run): Record<string, number> {
  return { [YOU]: run.you?.hp ?? 0, [RIVAL]: run.rival?.hp ?? 0 };
}

const sameLog = (a: RunLog, b: RunLog) => JSON.stringify(a) === JSON.stringify(b);

/** A fresh run for the mode: ranked resumes the server's log; a guest gets the day's draft and fresh dice. */
function freshRun(day: DayState, mode: Mode): Run {
  if (mode === 'ranked') return day.run ? rebuild(day, day.run) : startRun(day.seed, day.rival.hand);
  if (mode === 'guest') return startRun(day.seed, day.rival.hand, randomSeed('guest'));
  const seed = randomSeed('practice');
  return startRun(seed, day.rival.hand, dailyFightSeed(seed));
}

export class RunController {
  private snap: Snapshot;
  private listeners = new Set<() => void>();

  constructor(
    private day: DayState,
    private notice: (text: string) => void,
  ) {
    const mode: Mode = day.me.loggedIn ? 'ranked' : 'guest';
    const run = freshRun(day, mode);
    this.snap = { run, mode, phase: phaseOf(run), finish: day.finish, busy: false };
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  get = () => this.snap;

  /** Publishes a new snapshot (the run object is mutated in place by the shared rules). */
  private set(patch: Partial<Snapshot>) {
    const run = patch.run ?? this.snap.run;
    this.snap = { ...this.snap, ...patch, run, phase: phaseOf(run) };
    for (const fn of this.listeners) fn();
  }

  async pick(choice: number): Promise<void> {
    const { run, mode, busy } = this.snap;
    if (busy || phaseOf(run) !== 'draft' || choice < 0 || choice >= currentOffer(run).length) return;
    const round = run.log.picks.length;
    const error = pickCard(run, choice);
    if (error) {
      console.error(`ukiyo: local pick refused: ${error}`);
      return;
    }
    if (mode !== 'ranked') return this.set({});
    this.set({ busy: true });
    const res = await api.pick({ date: this.day.date, round, choice });
    this.set({ busy: false });
    if (isFail(res)) {
      this.notice(FRIENDLY[res.code]);
      return this.resync();
    }
    if (!sameLog(res.log, this.snap.run.log)) {
      console.error('ukiyo: pick log differs from the server; rebuilding');
      this.set({ run: rebuild(this.day, res.log) });
    }
  }

  /**
   * Plays one move. The local mirror answers at once so playback can start; in a ranked run
   * `settled` resolves once the server has answered (the result screen waits for it).
   * Returns null when the move was refused.
   */
  play(action: BattleAction): { played: Played; settled: Promise<void> } | null {
    const { run, mode, busy } = this.snap;
    if (busy || phaseOf(run) !== 'fight') return null;
    const before = hpOf(run);
    const turnNo = run.turn;
    const local = playTurn(run, action);
    if ('error' in local) {
      console.error(`ukiyo: local move refused: ${local.error}`);
      this.notice('That move is not ready yet.');
      return null;
    }
    const played = { outcome: local.outcome, before };
    if (mode !== 'ranked') {
      this.set({});
      return { played, settled: Promise.resolve() };
    }
    this.set({ busy: true });
    const settled = api.turn({ date: this.day.date, turn: turnNo, action }).then(async (res) => {
      this.set({ busy: false });
      if (isFail(res)) {
        this.notice(FRIENDLY[res.code]);
        return this.resync();
      }
      if (!sameLog(res.log, this.snap.run.log)) {
        console.error('ukiyo: turn log differs from the server; rebuilding');
        this.set({ run: rebuild(this.day, res.log) });
      }
      if (res.finish) this.set({ finish: res.finish });
    });
    return { played, settled };
  }

  /** Reloads the server's view of this run (after a refused or failed call). */
  private async resync(): Promise<void> {
    const s = await api.state();
    if (isFail(s)) return;
    this.day = s;
    this.set({ run: s.run ? rebuild(s, s.run) : startRun(s.seed, s.rival.hand), finish: s.finish });
  }

  /** An unscored rematch: a new draft and new dice against the same rival hand. */
  practice(): void {
    this.set({ mode: 'practice', run: freshRun(this.day, 'practice') });
  }
}

export function useRun(day: DayState, notice: (text: string) => void): { ctl: RunController; snap: Snapshot } {
  const [ctl] = useState(() => new RunController(day, notice));
  const snap = useSyncExternalStore(ctl.subscribe, ctl.get);
  return { ctl, snap };
}
