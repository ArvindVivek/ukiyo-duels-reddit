// Card mastery (docs/design/PROGRESSION.md): the cosmetic track, kept apart from card levels. Every
// duel that counts adds one to the plays of each card in the player's hand (settle, `cards.plays`);
// plays earn the card's print frames in turn, and the first card to reach a frame earns a style
// reward. Frames and rewards never change play.
//
// Tuning (2026-10-26): at 10 duels a day, a card in the main hand reaches its lacquer frame in the
// first sitting (10 plays), bronze on day 3, silver in about a week and pearl in about two weeks.
// Cards the player swaps in now and then take months: a long goal on top.
import { CARD_FRAMES, type CardFrame } from "../types";

/** Plays a card needs for each frame, in CARD_FRAMES order. */
export const MASTERY_PLAYS: readonly number[] = [10, 30, 75, 150];

export const FRAME_LABEL: Readonly<Record<CardFrame, string>> = {
  lacquer: "Lacquer",
  bronze: "Bronze",
  silver: "Silver",
  pearl: "Pearl",
};

/** The best frame a card's plays have earned, or null before the first. */
export function masteryFrame(plays: number): CardFrame | null {
  let frame: CardFrame | null = null;
  CARD_FRAMES.forEach((f, i) => {
    if (plays >= MASTERY_PLAYS[i]) frame = f;
  });
  return frame;
}

export interface MasteryProgress {
  frame: CardFrame | null;
  /** The next frame, or null once the card has its pearl frame. */
  next: CardFrame | null;
  /** Plays the next frame needs in all (not the plays left), or null at the top. */
  need: number | null;
  plays: number;
}

export function masteryProgress(plays: number): MasteryProgress {
  const p = Number.isFinite(plays) ? Math.max(0, Math.trunc(plays)) : 0;
  const i = MASTERY_PLAYS.findIndex((n) => p < n);
  return { frame: masteryFrame(p), next: i < 0 ? null : CARD_FRAMES[i], need: i < 0 ? null : MASTERY_PLAYS[i], plays: p };
}

/**
 * Style rewards for the first card to reach a frame: catalog ids from engine/content/cosmetics.ts
 * (source "mastery"). Granted once, in settle, the duel the frame is reached.
 */
export const MASTERY_REWARDS: readonly { frame: CardFrame; cosmetic: string }[] = [
  { frame: "bronze", cosmetic: "call-patience" },
  { frame: "silver", cosmetic: "sfin-gold" },
  { frame: "pearl", cosmetic: "frame-master" },
];

/** The mastery rewards earned by a collection's best card (`plays` per card). */
export function masteryRewards(plays: Iterable<number>): string[] {
  let best = 0;
  for (const p of plays) best = Math.max(best, p);
  const at = CARD_FRAMES.indexOf(masteryFrame(best) as CardFrame);
  return MASTERY_REWARDS.filter((r) => CARD_FRAMES.indexOf(r.frame) <= at).map((r) => r.cosmetic);
}
