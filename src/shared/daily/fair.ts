// The fairness check: how often a typical player beats Today's Rival on a given day's draft. The
// balance sim uses it to pick the day rerolls. Pure and seeded, so the server, the client and the
// sim all agree.
import { autoChoice, type DraftState } from '../engine/draft';
import { chooseAction } from '../engine/policy';
import { seededRng } from '../engine/rng';
import type { CardId } from '../engine/types';
import { dailyFightSeed, phaseOf, pickCard, playTurn, rivalHand, pickedHand, startRun, RIVAL_POLICY, type RivalPolicy } from './run';
import { FAIR_BAND, FAIR_SAMPLE, TYPICAL_PLAYER_TEMPERATURE } from './tuning';

/** How a simulated player chooses in its draft rounds: 0 or 1. */
export type Drafter = (draft: DraftState) => number;

/** A typical player drafts like the engine's auto-pick: the dearer card for them, minus what it leaves the rival. */
export const typicalDrafter: Drafter = (d) => autoChoice(d, 'a');

export type TypicalRun = { won: boolean; turns: number; hpLeft: number; dealt: number };

/** One player's ranked run on a day: their draft choices, then the policy with their own move noise. */
export function typicalRun(
  seed: string,
  who: string,
  drafter: Drafter = typicalDrafter,
  policy: RivalPolicy = RIVAL_POLICY,
  playerTemperature = TYPICAL_PLAYER_TEMPERATURE,
): TypicalRun & { hand: CardId[]; rivalHand: CardId[] } {
  const run = startRun(seed, dailyFightSeed(seed), policy);
  while (phaseOf(run) === 'draft') {
    const error = pickCard(run, drafter(run.draft));
    if (error) throw new Error(error);
  }
  while (phaseOf(run) === 'fight') {
    const a = chooseAction(run.you!, run.rival!, seededRng(seed, 'player', who, run.turn), playerTemperature);
    const r = playTurn(run, a);
    if ('error' in r) throw new Error(r.error);
  }
  return { ...run.result!, hand: pickedHand(run), rivalHand: rivalHand(run) };
}

/** Typical players' runs on a day (FAIR_SAMPLE of them, each with their own move noise). */
export function typicalRuns(
  seed: string,
  policy: RivalPolicy = RIVAL_POLICY,
  playerTemperature = TYPICAL_PLAYER_TEMPERATURE,
): TypicalRun[] {
  return Array.from({ length: FAIR_SAMPLE }, (_, i) =>
    typicalRun(seed, `t${i}`, typicalDrafter, policy, playerTemperature),
  );
}

export function winRate(runs: readonly TypicalRun[]): number {
  return runs.filter((r) => r.won).length / runs.length;
}

export function isFair(rate: number): boolean {
  return rate >= FAIR_BAND.min && rate <= FAIR_BAND.max;
}
