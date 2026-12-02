/**
 * A card as a player brings it (id, level, Gilded) → the KitCard the fight plays.
 *
 * Level 1 is the lifted Ukiyo card to the number (`getItem`). Each level above it applies one
 * authored LevelStep from LEVEL_TRACKS, in order; a Gilded card then adds its GildedDef. The
 * tables are injectable so tests can pin the arithmetic without the authored content.
 */
import { GILDED } from "./content/gilded";
import { TOURNAMENT_HP_BONUS, TOURNAMENT_LEVEL } from "./content/modes";
import { LEVEL_TRACKS } from "./content/levels";
import { getItem, traitName } from "./items";
import { BITE_BONUS, critOf, mergeTraits, type BattleKit, type KitCard, type KitTrait, type SpecialId } from "./turns";
import { MAX_LEVEL, MIN_LEVEL, type CardId, type GildedDef, type Hand, type HandCard, type LevelTrack } from "./types";

export interface KitTables {
  tracks: Readonly<Record<CardId, LevelTrack>>;
  gilded: Readonly<Record<CardId, GildedDef>>;
}

export const CONTENT_TABLES: KitTables = { tracks: LEVEL_TRACKS, gilded: GILDED };

/** A level as the fight reads it: a whole number from MIN_LEVEL to MAX_LEVEL (junk reads as 1). */
export function clampLevel(level: number): number {
  if (!Number.isFinite(level)) return MIN_LEVEL;
  return Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, Math.trunc(level)));
}

/** The Level 1 card, straight off the catalog. */
function levelOne(id: CardId): KitCard {
  const item = getItem(id);
  if (!item || item.base) throw new Error(`resolveKitCard: unknown card ${id}`);
  return {
    id: item.id,
    name: item.name,
    kind: item.slot,
    value: item.value,
    cooldown: item.cooldown,
    traits: item.trait ? [item.trait] : [],
    ...(item.special ? { effect: item.special } : {}),
    ...(item.crit !== undefined ? { crit: item.crit } : {}),
  };
}

/** The card at `level` (no Gilding): Level 1 plus track steps 0 .. level - 2. */
function atLevel(id: CardId, level: number, tables: KitTables): KitCard {
  const card = levelOne(id);
  const track = tables.tracks[id] ?? [];
  for (const step of track.slice(0, clampLevel(level) - 1)) {
    switch (step.stat) {
      case "value":
        card.value = Math.max(0, card.value + step.by);
        break;
      case "crit":
        card.crit = Math.max(0, critOf(card) + step.by);
        break;
      case "cooldown":
        // An ability never rests (it burns), so its 0 stays 0. A card's rest never goes below 1,
        // unless it was a no-wait card at Level 1 already.
        if (card.kind !== "special") card.cooldown = Math.max(Math.min(card.cooldown, 1), card.cooldown + step.by);
        break;
      case "trait":
        card.traits = mergeTraits([...card.traits, step.trait]);
        break;
    }
  }
  return card;
}

export function resolveKitCard(card: HandCard, tables: KitTables = CONTENT_TABLES): KitCard {
  const out = atLevel(card.id, card.level, tables);
  const gild = card.gilded ? tables.gilded[card.id] : undefined;
  if (gild) {
    if (gild.add?.length) out.traits = mergeTraits([...out.traits, ...gild.add]);
    if (gild.value) out.value = Math.max(0, out.value + gild.value);
  }
  return out;
}

export function buildKit(hand: Hand, tables: KitTables = CONTENT_TABLES): BattleKit {
  return { cards: hand.map((c) => (c ? resolveKitCard(c, tables) : null)), base: ["gamble"] };
}

/** Standardizes any hand to tournament standard (Level 6, Gilded, 25 health), for the sims. */
export function tournamentKit(hand: Hand | (CardId | null)[], tables: KitTables = CONTENT_TABLES): BattleKit {
  const normalized: Hand = hand.map((c) => {
    if (!c) return null;
    const id = typeof c === "string" ? c : c.id;
    return { id, level: TOURNAMENT_LEVEL, gilded: true };
  });
  return {
    ...buildKit(normalized, tables),
    hp: TOURNAMENT_HP_BONUS,
  };
}

/** What `value` is called on each ability's card, for a level's one-line change. */
const MAGNITUDE_LABEL: Record<SpecialId, string> = {
  gamble: "Bonus",
  whetstone: "Extra damage",
  "second-wind": "Heals",
  focus: "Bonus on the card it plays",
  smoke: "Cards ready sooner by",
  "iron-will": "Leaves you on",
  "battle-cry": "Extra damage all fight",
  oath: "Takes off each hit",
  poison: "Poison turns",
  "loaded-die": "Bonus on a winning roll",
  mirror: "Bonus on each hit sent back",
  firecracker: "Damage",
  ox: "Extra health",
  frost: "Frozen turns",
  hex: "Takes off their hits",
};

function valueLabel(card: KitCard): string {
  switch (card.kind) {
    case "weapon":
      return "Hits for";
    case "shield":
      return "Holds off";
    case "mend":
      return "Heals";
    case "special":
      return card.effect ? MAGNITUDE_LABEL[card.effect] : "Power";
  }
}

function traitChange(before: readonly KitTrait[], after: readonly KitTrait[], added: KitTrait): string {
  const name = traitName(added);
  const was = before.find((t) => t.t === added.t);
  const now = after.find((t) => t.t === added.t);
  const n = (t: KitTrait | undefined) => (t && "n" in t ? t.n : undefined);
  if (was && n(was) !== undefined && n(now) !== undefined) return `${name} ${n(was)} → ${n(now)}`;
  if (was) return "";
  return n(now) !== undefined ? `Adds ${name} ${n(now)}` : `Adds ${name}`;
}

/**
 * The plain change reaching `level` makes, e.g. "Rest 5 → 4", "Hits for 6 → 7", "Adds Pierce 1".
 * Empty at Level 1, past the track, or when the step changes nothing a player would see.
 */
export function describeLevel(id: CardId, level: number, tables: KitTables = CONTENT_TABLES): string {
  const to = clampLevel(level);
  const step = (tables.tracks[id] ?? [])[to - 2];
  if (to <= MIN_LEVEL || !step) return "";
  const before = atLevel(id, to - 1, tables);
  const after = atLevel(id, to, tables);
  const change = (label: string, a: number, b: number) => (a === b ? "" : `${label} ${a} → ${b}`);
  switch (step.stat) {
    case "value":
      return change(valueLabel(after), before.value, after.value);
    case "crit":
      return change("Crit", before.crit ?? BITE_BONUS, after.crit ?? BITE_BONUS);
    case "cooldown":
      return change("Rest", before.cooldown, after.cooldown);
    case "trait":
      return traitChange(before.traits, after.traits, step.trait);
  }
}
