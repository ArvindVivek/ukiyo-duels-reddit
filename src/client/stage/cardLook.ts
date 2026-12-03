// How each defend and heal card looks on the fighter beyond being held (owner, 2026-10-27: "be
// logical with how cards look on the player when used or equipped... not just hold each one").
// Armor is worn, not carried: the helmet and the straw hat go on the head, the gauntlets onto both
// fists, the cuirass onto the chest. And each shield meets a blow its own way (GuardSig): the
// gauntlets throw a curved energy shield, the temple bell rings a bronze dome, the turtle shell a
// hex dome, wood splinters, iron sparks. Each mend heals its own way (MendSig): tea steams, a
// bottle lets go blossoms, a salve glows amber. The effects are fx/spec.ts GUARD and MEND.
import type { GuardSig, MendSig } from "./contracts";

/** Where a worn card goes. A head card is a headwear gear piece (gear.ts), so it fits every Wanderer. */
export type CardWear = { slot: "head"; headwear: string } | { slot: "forearms" } | { slot: "torso" };

export const CARD_WEAR: Readonly<Record<string, CardWear>> = {
  helmet: { slot: "head", headwear: "head-kabuto" },
  strawhat: { slot: "head", headwear: "head-sedge" },
  gauntlets: { slot: "forearms" },
  armor: { slot: "torso" },
};

/** Every shield card (engine/items.ts slot "shield"), the base Defend and the always-there Guard. */
export const GUARD_SIG: Readonly<Record<string, GuardSig>> = {
  gauntlets: "aegis",
  templebell: "bell",
  turtleshell: "shell",
  umbrella: "parasol",
  warfan: "gust",
  spikeshield: "thorns",
  ironshield: "iron",
  buckler: "iron",
  helmet: "iron",
  armor: "iron",
  strawhat: "rice",
  "base-defend": "iron",
  guard: "iron",
  oakshield: "timber",
  doorplank: "timber",
  crate: "timber",
  bambooguard: "timber",
  ricesack: "rice",
  towershield: "slam",
  greatshield: "slam",
};

/** Every mend card (engine/items.ts slot "mend"). The base Heal and the always-there Tend keep the plain heal. */
export const MEND_SIG: Readonly<Record<string, MendSig>> = {
  greentea: "tea",
  gingertea: "tea",
  lotustea: "tea",
  sake: "blossom",
  plumwine: "blossom",
  dango: "food",
  riceball: "food",
  peach: "food",
  sweetpotato: "food",
  misosoup: "food",
  noodles: "food",
  salve: "amber",
  honeypot: "amber",
  bandages: "ribbon",
  herbs: "leaf",
  ginseng: "leaf",
  medbox: "jade",
  onsenegg: "steam",
};

export function cardWear(card: string | null | undefined): CardWear | null {
  return (card && CARD_WEAR[card]) || null;
}

/** A card this build has no row for (a newer server's) meets the blow in iron. */
export function guardSigOf(card: string): GuardSig {
  return GUARD_SIG[card] ?? "iron";
}

export function mendSigOf(card: string): MendSig | null {
  return MEND_SIG[card] ?? null;
}
