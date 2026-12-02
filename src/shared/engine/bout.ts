// Lifted from ukiyo@27cfd27 (bout.ts); diverges from Ukiyo on purpose (levels, Gilding, online duels).
/**
 * Fights with the AI on both sides, for pricing a matchup, measuring one, and seat cover.
 *
 * Each runs a fight to MAX_TURNS, where the turn cap always ends it. Pure and seeded throughout.
 */

import { mulberry32 } from "./rng";
import {
  MAX_TURNS,
  newFighter,
  resolveTurn,
  type BattleKit,
  type FighterState,
} from "./turns";
import { chooseAction } from "./policy";

/**
 * Simulate a matchup to price it. Uses the SAME policy the AI fights with, so
 * the price is the game that actually gets played.
 */
export function priceBout(a: BattleKit, b: BattleKit, seed: number, runs = 240): number {
  const { wins } = measureBout(a, b, seed, runs);
  // Never quote a certainty: a 0% or 100% price would hide how open a matchup is.
  return Math.min(0.92, Math.max(0.08, wins / Math.max(1, runs)));
}

/**
 * v20.3: the raw count behind a price, unclamped. Fights `runs` practice
 * bouts starting at fight number `from` and counts the A side's wins. Fight
 * number r always rolls the same dice (`seed + r * 7919`), so a measurement
 * taken in batches is exactly the one taken all at once, and a price stays
 * deterministic however its sampling is split.
 */
export function measureBout(
  a: BattleKit,
  b: BattleKit,
  seed: number,
  runs: number,
  from = 0,
): { wins: number; runs: number } {
  let wins = 0;
  const n = Math.max(0, Math.floor(runs));
  for (let r = from; r < from + n; r++) {
    const rng = mulberry32((seed + r * 7919) >>> 0);
    const fa = newFighter("a", "a", a);
    const fb = newFighter("b", "b", b);
    let winner: string | undefined;
    for (let t = 1; t <= MAX_TURNS && !winner; t++) {
      const out = resolveTurn(fa, fb, chooseAction(fa, fb, rng), chooseAction(fb, fa, rng), rng, t);
      if (out.over) winner = out.winnerId;
    }
    if (winner === "a") wins++;
  }
  return { wins, runs: n };
}

/** Drive a bout to its end with the AI on both sides — used for seat cover. */
export function autoFight(a: BattleKit, b: BattleKit, seed: number): { winner: "a" | "b"; turns: number } {
  const rng = mulberry32(seed);
  const fa: FighterState = newFighter("a", "a", a);
  const fb: FighterState = newFighter("b", "b", b);
  for (let t = 1; t <= MAX_TURNS; t++) {
    const out = resolveTurn(fa, fb, chooseAction(fa, fb, rng), chooseAction(fb, fa, rng), rng, t);
    if (out.over) return { winner: out.winnerId === "a" ? "a" : "b", turns: t };
  }
  return { winner: fa.hp >= fb.hp ? "a" : "b", turns: MAX_TURNS };
}
