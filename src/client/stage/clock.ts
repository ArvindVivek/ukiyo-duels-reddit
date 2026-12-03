// One clock for one turn's cues (contracts.ts Playback), ported from the source app's client/playback.ts. The stage and the HUD both read it,
// so a hit-stop freezes the blade and the damage number together. Pure: time only moves in `tick`.
import type { Cue, CuePlan, Playback } from "./contracts";

/** Longest real-time gap one tick may cover, so a backgrounded tab does not jump a whole turn. */
const MAX_STEP_MS = 100;
/**
 * The most a late turn speeds up to finish inside its real budget: enough to win back a crit's
 * hit-stop and slow motion, or a slow device's capped steps, without the turn turning into a blur.
 */
const MAX_CATCH_UP = 4;

/**
 * `budgetMs` is the real time the turn may take: the engine opens the next pick that long after it
 * resolves (engine/timeline.ts counts hit-stop and slow motion inside the beats). Hit-stops, slow
 * motion and capped steps on a slow device all run the clock behind the wall, so a late playback
 * speeds up to end on time instead of eating the next pick's timer. Without a budget it never does.
 */
export function createPlayback(plan: CuePlan, startRealMs: number, budgetMs?: number): Playback {
  const endReal = budgetMs === undefined ? Infinity : startRealMs + budgetMs;
  let time = 0;
  let lastReal = startRealMs;
  let next = 0; // index of the first cue not yet emitted
  let hurryRate = 1;
  let catchUp = 1;
  let freezeUntilReal = -Infinity;
  let slowUntil = -Infinity;
  let slowRate = 1;
  let finished = false;
  const subs = new Set<(cue: Cue, late: boolean) => void>();
  const doneSubs = new Set<() => void>();

  const rate = () => {
    if (lastReal < freezeUntilReal) return 0;
    const base = time < slowUntil ? slowRate : 1;
    return base * hurryRate * catchUp;
  };

  const emitUpTo = (t: number, late: boolean) => {
    while (next < plan.cues.length && plan.cues[next].at <= t) {
      const cue = plan.cues[next++];
      if (!late && cue.kind === "hitstop") freezeUntilReal = lastReal + cue.ms;
      if (!late && cue.kind === "slowmo") {
        slowUntil = cue.at + cue.ms;
        slowRate = Math.min(1, Math.max(0.2, cue.rate));
      }
      for (const fn of subs) fn(cue, late);
    }
  };

  const finish = () => {
    if (finished) return;
    finished = true;
    for (const fn of doneSubs) fn();
  };

  return {
    plan,
    time: () => time,
    rate,
    done: () => finished,
    subscribe(fn) {
      for (let i = 0; i < next; i++) fn(plan.cues[i], true);
      subs.add(fn);
      return () => subs.delete(fn);
    },
    onDone(fn) {
      if (finished) fn();
      else doneSubs.add(fn);
      return () => doneSubs.delete(fn);
    },
    hurry(r) {
      hurryRate = Math.max(1, r);
      freezeUntilReal = -Infinity;
    },
    skip() {
      time = plan.totalMs;
      emitUpTo(Infinity, true);
      finish();
    },
    tick(realNowMs) {
      if (finished) return;
      const raw = Math.max(0, realNowMs - lastReal);
      // A freeze that ends inside this step only stops the clock for its own part of the step.
      const frozen = Math.min(raw, Math.max(0, Math.min(realNowMs, freezeUntilReal) - lastReal));
      lastReal = realNowMs;
      const running = Math.min(MAX_STEP_MS, raw - frozen);
      // The rate that would land the rest exactly on the budget's end, from here.
      const left = endReal - realNowMs;
      catchUp = endReal === Infinity ? 1 : left <= 0 ? MAX_CATCH_UP : Math.min(MAX_CATCH_UP, Math.max(1, (plan.totalMs - time) / left));
      time = Math.min(plan.totalMs, time + running * (time < slowUntil ? slowRate : 1) * hurryRate * catchUp);
      emitUpTo(time, false);
      if (time >= plan.totalMs && next >= plan.cues.length) finish();
    },
  };
}
