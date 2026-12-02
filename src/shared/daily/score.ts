// The day's score, with its parts in plain words for the result card. Weights: tuning.ts SCORE.
import { MAX_TURNS } from '../engine/turns';
import type { RunResult } from './run';
import { SCORE } from './tuning';

export type ScorePart = { label: string; points: number };
export type Score = { total: number; parts: ScorePart[] };

export function scoreRun(r: RunResult): Score {
  if (r.won) {
    const saved = Math.max(0, MAX_TURNS - r.turns);
    const parts: ScorePart[] = [
      { label: 'Win', points: SCORE.winBase },
      { label: `${r.hpLeft} health left × ${SCORE.perHealthLeft}`, points: r.hpLeft * SCORE.perHealthLeft },
      { label: `${saved} turns to spare × ${SCORE.perTurnSaved}`, points: saved * SCORE.perTurnSaved },
    ];
    return { total: parts.reduce((s, p) => s + p.points, 0), parts };
  }
  const parts: ScorePart[] = [
    { label: `${r.dealt} damage dealt × ${SCORE.perDamageOnLoss}`, points: r.dealt * SCORE.perDamageOnLoss },
  ];
  return { total: parts[0].points, parts };
}

/** "1,795" */
export function formatScore(n: number): string {
  return n.toLocaleString('en-US');
}
