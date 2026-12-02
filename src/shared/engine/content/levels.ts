// Levels 2-10 for every card (docs/design/PROGRESSION.md): every level is one visible, authored
// stat step. Level 1 is Ukiyo's tuned numbers. The sim gates (one level up wins 56-66 %, three levels
// up 70-85 %) are checked by tests/sim/levels.sim.ts; the fighter's health by progression.sim.ts.
//
// Tuning (2026-10-26, the owner: "all level ups should be somewhat stat increases"): 1.0.2 stepped stats
// on alternate levels and gave the levels between a print frame, to hold one level up near 55 %. The
// frames now come from card mastery instead (engine/content/mastery.ts), and every level steps a stat.
// A mirror duel is decided by a point or two, so each kind takes its cheapest steps, measured
// hand-wide by the progression matrix: a weapon's pierce +1 or crit +1 (about 4 % each; a hit +1 is
// 21 %), a shield's rest or rally (1-2 %) and a guard +1 late (2 %), a mend's rest, ward, regen and
// cleanse (1-5 %; heal +1 is 7 %), an ability's ward +1 (2 %). A level never adds a Gilded-only perk,
// and never the trait the card's own Gilded form adds (tests/unit/content.test.ts), so Gilding stays new.
import { ITEMS, type Item } from "../items";
import type { KitTrait } from "../turns";
import { MAX_LEVEL, MIN_LEVEL, type CardId, type LevelStep, type LevelTrack } from "../types";
import { GILDED } from "./gilded";

const value = (by = 1): LevelStep => ({ stat: "value", by });
const crit = (by = 1): LevelStep => ({ stat: "crit", by });
const rest = (by = -1): LevelStep => ({ stat: "cooldown", by });
const trait = (t: KitTrait): LevelStep => ({ stat: "trait", trait: t });
const pierce = trait({ t: "pierce", n: 1 });
const rally = trait({ t: "rally", n: 1 });
const regen = trait({ t: "regen", n: 1 });
const ward = trait({ t: "ward", n: 1 });
const surge = trait({ t: "surge", n: 1 });
const cleanse = trait({ t: "cleanse" });

/** Stat steps a card takes from Level 2 to 10: one a level. */
const STAT_STEPS = MAX_LEVEL - MIN_LEVEL;

const gildedTrait = (item: Item) => GILDED[item.id]?.add?.[0]?.t;

/**
 * Weapon: pierce +1 (it ignores 1 more of their guard) and crit +1 in turn, pierce first. A hit +1
 * swings a mirror duel by about 21 %; pierce and crit are the smallest steps a weapon has. A weapon
 * whose Gilded form is pierce takes crit on every level.
 */
function weaponStats(item: Item): LevelStep[] {
  const pierces = gildedTrait(item) !== "pierce";
  return Array.from({ length: STAT_STEPS }, (_, i) => (pierces && i % 2 === 0 ? pierce : crit()));
}

/**
 * Shield: one turn less rest on its first two odd steps, rally +1 between, then guard +1 and rally
 * in turn. More rest steps would leave a 6-turn shield up nearly every turn, which wins too much. A
 * no-wait shield takes rally where the rests would go.
 */
function shieldStats(item: Item): LevelStep[] {
  let cd = item.cooldown;
  const restOrRally = () => (cd > 1 ? (cd--, rest()) : rally);
  const plan: (() => LevelStep)[] = [restOrRally, () => rally, restOrRally, () => rally, () => value(), () => rally, () => rally, () => value(), () => rally];
  return plan.map((step) => step());
}

/**
 * Mend: one turn less rest on its first two odd steps (the cheapest step a heal has), clears poison
 * once, then ward and regen in turn. A mend whose Gilded form is ward grows regen in its place (and
 * the other way round); one that already cleanses (or cleanses when Gilded) takes ward there. Heal +1
 * is never a step: it is worth twice a ward.
 */
function mendStats(item: Item): LevelStep[] {
  let cd = item.cooldown;
  let cleansed = item.trait?.t === "cleanse" || gildedTrait(item) === "cleanse";
  const wardOrRegen = gildedTrait(item) === "ward" ? regen : ward;
  const regenOrWard = gildedTrait(item) === "regen" ? ward : regen;
  const clear = () => (cleansed ? wardOrRegen : ((cleansed = true), cleanse));
  const restOr = (fallback: () => LevelStep) => () => (cd > 1 ? (cd--, rest()) : fallback());
  const plan: (() => LevelStep)[] = [
    restOr(clear),
    clear,
    restOr(() => wardOrRegen),
    () => wardOrRegen,
    () => regenOrWard,
    () => wardOrRegen,
    () => regenOrWard,
    () => wardOrRegen,
    () => regenOrWard,
  ];
  return plan.map((step) => step());
}

/**
 * Ability: ward +1 (it also holds off 1 of a blow the turn it is played). Raising an ability's
 * own number costs more than a ward on almost every ability, so only the four where ward can never
 * fire grow their number: the passives (never played), the Mirror Charm (it already takes none of
 * the blow) and the Smoke Bomb (every blow misses). The Smoke Bomb readies cards 2 -> 5 sooner on
 * its first three stat steps, then grows surge (playing it also makes your next hit land 1 more).
 */
function abilityStats(item: Item): LevelStep[] {
  switch (item.special) {
    case "smoke":
      return Array.from({ length: STAT_STEPS }, (_, i) => (i < 3 ? value() : surge));
    case "ox":
    case "iron-will":
      // Passives grow their base number at milestones (levels 7 and 10) and ward on other steps,
      // so drafted/tournament kits keep passives balanced alongside active abilities.
      return Array.from({ length: STAT_STEPS }, (_, i) => (i === 5 || i === 8 ? value() : ward));
    case "mirror":
      return Array.from({ length: STAT_STEPS }, () => value());
    default:
      return Array.from({ length: STAT_STEPS }, () => ward);
  }
}

function statsFor(item: Item): LevelStep[] {
  switch (item.slot) {
    case "weapon":
      return weaponStats(item);
    case "shield":
      return shieldStats(item);
    case "mend":
      return mendStats(item);
    case "special":
      return abilityStats(item);
  }
}

const CARDS = ITEMS.filter((i) => !i.base);

/** LEVEL_TRACKS[id][0] is what Level 2 adds … [8] is Level 10. */
export const LEVEL_TRACKS: Readonly<Record<CardId, LevelTrack>> = Object.fromEntries(
  CARDS.map((i) => [i.id, statsFor(i)]),
);
