// The fairness check: how often a typical player beats a given rival hand on a given day. Used by
// the balance sim to pick the day rerolls, and live when crowning the community rival (a winning
// hand that would leave a typical player outside FAIR_BAND is passed over). Pure and seeded, so
// the server, the client and the sim all agree.
import { applyDraftPick, autoChoice, createDraft, isDraftDone } from '../engine/draft';
import { chooseAction } from '../engine/policy';
import { seededRng } from '../engine/rng';
import type { CardId } from '../engine/types';
import { dailyFightSeed, phaseOf, pickCard, playTurn, startRun, RIVAL_POLICY, type RivalPolicy } from './run';
import { FAIR_BAND, FAIR_SAMPLE, TYPICAL_PLAYER_TEMPERATURE } from './tuning';

/** The engine's auto-pick for seat a: what a typical player drafts. Returns the pick indices. */
export function typicalPicks(seed: string): number[] {
  let d = createDraft('pick3', seed);
  const picks: number[] = [];
  while (!isDraftDone(d)) {
    const c = autoChoice(d, 'a');
    picks.push(c);
    // Seat b must pick too or the engine's round never advances (the live run does the same).
    d = applyDraftPick(applyDraftPick(d, 'a', c).draft, 'b', 0).draft;
  }
  return picks;
}

export type TypicalRun = { won: boolean; turns: number; hpLeft: number; dealt: number };

/** One typical player's ranked run: given picks, then the policy with their own move noise. */
export function typicalRun(
  seed: string,
  picks: number[],
  rivalHand: CardId[],
  who: string,
  policy: RivalPolicy = RIVAL_POLICY,
  playerTemperature = TYPICAL_PLAYER_TEMPERATURE,
): TypicalRun & { hand: CardId[] } {
  const run = startRun(seed, rivalHand, dailyFightSeed(seed), policy);
  for (const p of picks) pickCard(run, p);
  while (phaseOf(run) === 'fight') {
    const a = chooseAction(run.you!, run.rival!, seededRng(seed, 'player', who, run.turn), playerTemperature);
    const r = playTurn(run, a);
    if ('error' in r) throw new Error(r.error);
  }
  return { ...run.result!, hand: run.log.picks.map((p, r) => run.draft.offers.a[r][p]) };
}

/** Typical players' runs against a rival on a day (FAIR_SAMPLE of them, each with their own noise). */
export function typicalRuns(
  seed: string,
  rivalHand: CardId[],
  policy: RivalPolicy = RIVAL_POLICY,
  playerTemperature = TYPICAL_PLAYER_TEMPERATURE,
): TypicalRun[] {
  const picks = typicalPicks(seed);
  return Array.from({ length: FAIR_SAMPLE }, (_, i) => typicalRun(seed, picks, rivalHand, `t${i}`, policy, playerTemperature));
}

export function winRate(runs: readonly TypicalRun[]): number {
  return runs.filter((r) => r.won).length / runs.length;
}

export function isFair(rate: number): boolean {
  return rate >= FAIR_BAND.min && rate <= FAIR_BAND.max;
}
