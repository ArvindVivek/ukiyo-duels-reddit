// What a card face shows, decided away from React so it can be tested in node: the kind, the key
// number, the rest sweep, the level, the Gilded frame, and the one-line preview a lifted card reads
// out. Every number comes from the real kit (engine/kit resolveKitCard, engine/turns), so a card can
// never promise what the fight does not do.
// Ported from the Ukiyo Duels web game (client/ui/card/cardModel.ts at 06c398c); only the import
// paths changed.
import { getItem, traitText } from "../../shared/engine/items";
import { resolveKitCard } from "../../shared/engine/kit";
import {
  GUARD_VALUE,
  KEEN_BITE_FROM,
  BITE_ROLL,
  STRIKE_DAMAGE,
  TEND_HEAL,
  cardAt,
  cardReady,
  critOf,
  hasEffect,
  hasTrait,
  isPassive,
  luckyFace,
  specialText,
  strikeDamage,
  type BattleAction,
  type FighterState,
  type KitCard,
} from "../../shared/engine/turns";
import { CARD_RARITY } from "../../shared/engine/content/cards";
import { GILDED } from "../../shared/engine/content/gilded";
import type { HandCard, Rarity } from "../../shared/engine/types";

/** The icon a card is marked with: each one a different SHAPE, not only a different color. */
export type Glyph = "weapon" | "shield" | "mend" | "ability" | "dice";

/** A card's color family, as in Ukiyo: its frame, glow and badge all wear it (duel.css kind tokens). */
export type CardKind = "attack" | "defend" | "heal" | "ability" | "luck";

const KIND_OF: Record<Glyph, CardKind> = { weapon: "attack", shield: "defend", mend: "heal", ability: "ability", dice: "luck" };

export function kindOf(glyph: Glyph): CardKind {
  return KIND_OF[glyph];
}

/**
 * How much of the picture the rest veil covers, 0 to 1: Ukiyo's cooldown sweep. A card that rests 3
 * covers it whole the turn it is played and drains a third a turn.
 */
export function restCover(rest: number, total: number): number {
  if (rest <= 0) return 0;
  return Math.min(1, rest / Math.max(rest, total, 1));
}

/** How a card sits in the tray. */
export type CardState = "ready" | "resting" | "lifted" | "locked" | "disabled";

export interface CardFace {
  /** Stable key: the slot for a hand card, the move kind for a move. */
  key: string;
  /** The picture's id in itemArt.ts (the item id; "base-attack" and so on for a move). */
  art: string;
  name: string;
  glyph: Glyph;
  /** Null on the four moves, which have no rarity. */
  rarity: Rarity | null;
  /** The number printed big: damage, block or heal. Null on an ability. */
  value: number | null;
  /** The few words under an ability's name (engine SPECIAL_SHORT via the item's `short`). */
  short: string;
  /** Turns left before it can be played again (0: ready). */
  rest: number;
  /** How long it rests after a play, so the sweep knows what share is still to wait (0: never rests). */
  restTotal: number;
  /** Null on the moves. */
  level: number | null;
  gilded: boolean;
  /** What the Gilding adds, in a line (null when not Gilded). */
  gildedText: string | null;
  /** Works by itself, never played (Lucky Charm, Ox Charm). */
  passive: boolean;
  /** A one-use ability already played this fight. */
  spent: boolean;
  /** Frost: every bought card is locked this turn. */
  frozen: boolean;
  /** The action that plays it, or null for a passive. */
  action: BattleAction | null;
  /** One plain line for the preview bar. */
  preview: string;
}

const turns = (n: number) => `${n} more turn${n === 1 ? "" : "s"}`;

/** What Battle Cry and other buffs add to every hit right now (0 without a fighter). */
function hitBonus(f: FighterState | null): number {
  return f ? strikeDamage(f) - STRIKE_DAMAGE : 0;
}

/** Joins the phrases of a line. The no-break space keeps the dot on the phrase before it, so a narrow
 * card wraps after a dot, never inside "crit on 5-6: 8" or between it and its dot. */
const SEP = "\u00a0· ";
const NB = "\u00a0";

/** "6 damage · crit on 6: 9" (a keen edge: "crit on 5-6"), with the card's own perk after it. */
export function weaponLine(card: KitCard, bonus = 0): string {
  const base = card.value + bonus;
  const from = hasTrait(card, "keen") ? KEEN_BITE_FROM : BITE_ROLL;
  const on = from === BITE_ROLL ? `${BITE_ROLL}` : `${from}-${BITE_ROLL}`;
  return `${base}${NB}damage${SEP}crit${NB}on${NB}${on}:${NB}${base + critOf(card)}`;
}

const turnWord = (n: string): string => (n === "1" ? "turn" : "turns");

/**
 * The engine's perk and Gilded text in the game's own word for a cooldown, "wait" (the card face
 * says "Waits 3 turns"): "makes the attacker's card rest 1 turn longer" reads "makes the attacker's
 * card wait 1 more turn". The engine text is a frozen contract, so the client rewrites it here.
 */
export function waitWords(text: string): string {
  return text
    .replace(/\brest (\d+) turns? longer\b/g, (_m, n: string) => `wait ${n} more ${turnWord(n)}`)
    .replace(/\brest (\d+) turns? less\b/g, (_m, n: string) => `wait ${n} fewer ${turnWord(n)}`)
    .replace(/\brests (\d+) (?:more|longer)\b/g, (_m, n: string) => `waits ${n} more ${turnWord(n)}`)
    .replace(/\brests\b/g, "waits")
    .replace(/\bRests\b/g, "Waits")
    .replace(/\brest\b/g, "wait");
}

/** The first perk the card carries that is not the keen edge (already in the crit line). */
function perkLine(card: KitCard): string {
  const t = card.traits.find((x) => x.t !== "keen");
  return t ? waitWords(traitText(t)) : "";
}

/** The one line a lifted card reads out, from its real kit numbers. */
export function previewLine(card: KitCard, opts: { rest?: number; bonus?: number; spent?: boolean; frozen?: boolean } = {}): string {
  if (card.kind === "special" && card.effect) {
    if (opts.spent) return "Used. Each ability plays once a fight";
    return specialText(card.effect, card.value);
  }
  if (opts.frozen) return "Frozen this turn: bought cards cannot be played";
  if (opts.rest && opts.rest > 0) return `Waits ${turns(opts.rest)}`;
  const perk = perkLine(card);
  const rest = card.cooldown > 0 ? `${SEP}then${NB}waits${NB}${card.cooldown}` : "";
  const tail = `${rest}${perk ? `${SEP}${perk}` : ""}`;
  switch (card.kind) {
    case "weapon":
      return weaponLine(card, opts.bonus) + rest;
    case "shield":
      return `Blocks${NB}${card.value} this turn${tail}`;
    case "mend":
      return `Heals${NB}${card.value}${tail}`;
    default:
      return card.name;
  }
}

/** The Lucky Roll's table, in a line: derived from the engine's die so it can never drift. */
export function luckyLine(): string {
  const good = [4, 5, 6].map(luckyFace).join(", ");
  const bad = [1, 2, 3].map((f) => -luckyFace(f)).join(", ");
  return `Once a fight. Roll 4, 5 or 6: hits them ${good}. Roll 1, 2 or 3: you take ${bad}. No guard stops it`;
}

const glyphOf = (card: KitCard): Glyph =>
  card.kind === "special" ? (card.effect === "loaded-die" ? "dice" : "ability") : card.kind;

/**
 * A hand card's face. With a fighter it reads the live state (rests, spent, frozen); without one
 * (a draft offer, the versus screen) it shows the card fresh.
 */
export function cardFace(hand: HandCard, slot: number, f: FighterState | null = null): CardFace {
  const card = (f && cardAt(f, slot)) || resolveKitCard(hand);
  const special = card.kind === "special";
  const effect = card.effect;
  const passive = special && isPassive(effect);
  const spent = special && !!f && !!effect && f.spent.includes(effect);
  const frozen = !special && !!f && hasEffect(f, "frost");
  const rest = !special && f ? (f.cooldowns[slot] ?? 0) : 0;
  return {
    key: `slot-${slot}`,
    art: hand.id,
    name: card.name,
    glyph: glyphOf(card),
    rarity: CARD_RARITY[hand.id] ?? "common",
    value: special ? null : card.value + (card.kind === "weapon" ? hitBonus(f) : 0),
    short: getItem(hand.id)?.short ?? "",
    rest,
    restTotal: special ? 0 : Math.max(rest, card.cooldown),
    level: hand.level,
    gilded: hand.gilded,
    gildedText: hand.gilded ? waitWords(GILDED[hand.id]?.text ?? "") || null : null,
    passive,
    spent,
    frozen,
    action: passive ? null : { kind: "card", slot },
    preview: passive && effect ? specialText(effect, card.value) : previewLine(card, { rest, bonus: hitBonus(f), spent, frozen }),
  };
}

export type MoveKind = "strike" | "guard" | "tend" | "gamble";
export const MOVES: readonly MoveKind[] = ["strike", "guard", "tend", "gamble"];

/** The base moves' pictures are the engine's base items (engine/items.ts). */
const MOVE_ART: Record<MoveKind, string> = { strike: "base-attack", guard: "base-defend", tend: "base-heal", gamble: "base-luck" };

/** The four always-there moves: Attack 2, Defend 1, Heal 1, Lucky Roll once. */
export function moveFace(kind: MoveKind, f: FighterState | null = null): CardFace {
  const common = { key: kind, art: MOVE_ART[kind], rarity: null, rest: 0, restTotal: 0, level: null, gilded: false, gildedText: null, passive: false, frozen: false, action: { kind } as BattleAction };
  switch (kind) {
    case "strike": {
      const dmg = f ? strikeDamage(f) : STRIKE_DAMAGE;
      return { ...common, name: "Attack", glyph: "weapon", value: dmg, short: "Always there", spent: false, preview: `${dmg} damage. Always there, never rests` };
    }
    case "guard":
      return { ...common, name: "Defend", glyph: "shield", value: GUARD_VALUE, short: "Always there", spent: false, preview: `Blocks ${GUARD_VALUE} this turn. Always there` };
    case "tend":
      return { ...common, name: "Heal", glyph: "mend", value: TEND_HEAL, short: "Always there", spent: false, preview: `Heals ${TEND_HEAL}. Always there` };
    case "gamble": {
      const spent = !!f && f.spent.includes("gamble");
      return {
        ...common,
        name: "Lucky Roll",
        glyph: "dice",
        value: null,
        short: "Once a fight",
        spent,
        preview: spent ? "Used. The Lucky Roll plays once a fight" : luckyLine(),
      };
    }
  }
}

/** Can this face be picked right now (before the screen's own locks: phase, busy, already locked)? */
export function facePlayable(face: CardFace, f: FighterState | null): boolean {
  if (!face.action || face.spent || face.passive) return false;
  if (!f) return true;
  if (face.action.kind === "card") return cardReady(f, face.action.slot ?? -1);
  if (face.action.kind === "gamble") return !f.spent.includes("gamble");
  return true;
}

/** The two actions are the same pick. */
export function sameAction(a: BattleAction | null | undefined, b: BattleAction | null | undefined): boolean {
  if (!a || !b || a.kind !== b.kind) return false;
  return a.kind !== "card" || (b.kind === "card" && a.slot === b.slot);
}
