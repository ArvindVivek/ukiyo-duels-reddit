// The day's score, with its parts in plain words for the result card. Weights: tuning.ts SCORE.
import { MAX_TURNS } from '../engine/turns';
import type { RunResult } from './run';
import { SCORE } from './tuning';

export type ScorePart = { label: string; points: number };
export type Score = { total: number; parts: ScorePart[] };

/** "14 health left, 40 points each": the row's points column shows the computed result, no bare multiplier. */
const each = (what: string, per: number): string => `${what}, ${per} points each`;

export function scoreRun(r: RunResult): Score {
  if (r.won) {
    const saved = Math.max(0, MAX_TURNS - r.turns);
    const parts: ScorePart[] = [
      { label: 'Win', points: SCORE.winBase },
      { label: each(`${r.hpLeft} health left`, SCORE.perHealthLeft), points: r.hpLeft * SCORE.perHealthLeft },
      { label: each(`${saved} turns to spare`, SCORE.perTurnSaved), points: saved * SCORE.perTurnSaved },
    ];
    return { total: parts.reduce((s, p) => s + p.points, 0), parts };
  }
  const parts: ScorePart[] = [
    { label: each(`${r.dealt} damage dealt`, SCORE.perDamageOnLoss), points: r.dealt * SCORE.perDamageOnLoss },
  ];
  return { total: parts[0].points, parts };
}

/** "1,795" */
export function formatScore(n: number): string {
  return n.toLocaleString('en-US');
}
