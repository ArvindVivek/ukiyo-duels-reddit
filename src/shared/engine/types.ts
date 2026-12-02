// FROZEN CONTRACTS (Phase 0, 2026-10-25). Every engine module, the server and the client build
// against these. Change one only as a deliberate step that updates every user in the same commit.
// Design: docs/design/PLAN.md (Parts 1, 2 and 4).
import type { EventId } from "./content/events";
import type { BattleAction, KitTrait, TurnOutcome } from "./turns";

// ---- cards ------------------------------------------------------------------

/** An Item id from engine/items.ts ("katana", "greentea", "smoke"…). */
export type CardId = string;
export type CardKind = "weapon" | "shield" | "mend" | "special";
/** How unusual a card is, never how strong: level is the power (PLAN 2.1). */
export type Rarity = "common" | "rare" | "epic" | "legendary";
export const RARITIES: readonly Rarity[] = ["common", "rare", "epic", "legendary"];

/** Level 1 is Ukiyo's tuned numbers; draft modes always play Level 1 (PLAN 2.2). */
export const MIN_LEVEL = 1;
export const MAX_LEVEL = 10;

/**
 * One authored change a level makes, applied in order on top of the Level 1 card.
 * `value` is what a weapon hits for, a shield holds, a mend heals, or an ability's magnitude
 * (ABILITY_MAGNITUDE below). `cooldown` is negative to shorten the rest, never below 1.
 * `trait` adds a perk, or raises an existing one of the same `t` by its `n`.
 */
export type LevelStep =
  | { stat: "value"; by: number }
  | { stat: "crit"; by: number }
  | { stat: "cooldown"; by: number }
  | { stat: "trait"; trait: KitTrait };

/**
 * Print frames a card earns by being played (card mastery, engine/content/mastery.ts), in order. A
 * cosmetic only: shown on the card face, never in play. Until 1.0.3 they were every other card level.
 */
export const CARD_FRAMES = ["lacquer", "bronze", "silver", "pearl"] as const;
export type CardFrame = (typeof CARD_FRAMES)[number];

/** LEVEL_TRACKS[id] has exactly MAX_LEVEL - 1 steps: index 0 is Level 2, index 8 is Level 10. */
export type LevelTrack = readonly LevelStep[];

/**
 * A card's Gilded form (PLAN 2.3): one authored trait that changes how it plays. Built ONLY from
 * the KitTrait vocabulary (including the Gilded-only perks below) plus an optional magnitude
 * bump, so the engine needs no per-card code.
 */
export interface GildedDef {
  /** Player-facing, e.g. "Gilded Katana: crits ignore guard". */
  name: string;
  /** One plain sentence saying what changes. */
  text: string;
  add?: readonly KitTrait[];
  /** Added to `value` (an ability's magnitude, a weapon's hit…). */
  value?: number;
}

/**
 * What KitCard.value means on an ability, at Level 1 (= Ukiyo's constant). The engine reads the
 * card's value instead of the constant, so a level or Gilding can raise it.
 */
export const ABILITY_MAGNITUDE = {
  whetstone: "extra damage on the swing (4)",
  "second-wind": "health healed (3)",
  focus: "added to the card it plays (0)",
  smoke: "turns your resting cards come closer (2)",
  "iron-will": "health it leaves you on (1)",
  "battle-cry": "damage added for the rest of the fight (1)",
  oath: "damage taken off each blow, for 3 turns (2)",
  poison: "turns of poison, 1 a turn (5)",
  "loaded-die": "added to a winning face (0)",
  mirror: "added to each reflected hit (0)",
  firecracker: "damage straight through guard (5)",
  ox: "extra starting health (5)",
  frost: "turns their bought cards stay frozen (1)",
  hex: "taken off each of their hits, for 2 turns (3)",
} as const;

/**
 * Gilded-only perks, added to KitTrait in engine/turns.ts (PLAN 1.3). Each gets a test and a
 * rulebook line, and fires a `{ kind: "perk" }` BattleEvent so the client can stage it:
 *   { t: "thorns"; n }  shield: when its guard stops or soaks a blow, the attacker takes n
 *   { t: "flow" }       weapon: a crit makes this card's rest 1 shorter
 *   { t: "echo"; n }    weapon: a crit leaves Rally n (your next hit lands n more)
 *   { t: "sunder" }     weapon: a crit ignores guard
 *   { t: "twin"; n }    weapon: a second blow of n with its own roll (no crit bonus)
 *   { t: "toll"; n }    shield: a full block makes the attacker's played card rest n more
 *   { t: "surge"; n }   ability: playing it also leaves Rally n
 * and `{ t: "ward"; n }` is also legal on an ability (guards n that turn).
 * The event: { kind: "perk"; by: string; perk: GildedPerk; amount?: number; target?: string; slot?: number }
 */
export type GildedPerk = "thorns" | "flow" | "echo" | "sunder" | "twin" | "toll" | "surge";

// ---- hands --------------------------------------------------------------------

/** A card as a player brings it: which one, at what level, Gilded or not. */
export interface HandCard {
  id: CardId;
  level: number;
  gilded: boolean;
}
/** Always HAND_SLOTS long: slots 0-3 are cards (weapon/shield/mend), 4-5 are abilities. */
export type Hand = (HandCard | null)[];
export const HAND_CARD_SLOTS = 4;
export const HAND_ABILITY_SLOTS = 2;
export const HAND_SLOTS = HAND_CARD_SLOTS + HAND_ABILITY_SLOTS;
/** Road Duel hands may carry this many Gilded cards (slots open at Provinces 3 and 6). */
export const MAX_GILDED_IN_HAND = 2;

// ---- matches ------------------------------------------------------------------

export type Seat = "a" | "b";
export type ModeId = "road" | "pick3" | "give-take" | "pilgrimage" | "event" | "friendly" | "practice";
export type DraftKind = "pick3" | "give-take";
export type MatchPhase = "draft" | "versus" | "pick" | "playback" | "over";
export type OverReason = "ko" | "decided" | "forfeit" | "timeouts";

export interface MatchRules {
  draft: DraftKind | null;
  /** Draft and tournament modes play cards at this level and Gilded. Null = the hand's own. */
  forceLevel: number | null;
  gildAll: boolean;
  /** Standardized fighter bonus HP in tournament/draft modes (e.g. 5 for 25 HP). Null = use player's fighter level HP. */
  forceHp?: number | null;
  /** Turn 1 includes reading the opponent's hand (PLAN 1.2). */
  firstPickMs: number;
  pickMs: number;
  draftPickMs: number;
  versusMs: number;
  /** This many moves made by the AI for an away player, over the match, forfeit it. */
  timeoutForfeit: number;
  /** A Festival Event's rule twist (engine/content/events.ts), set only in event matches. */
  event?: EventId | null;
}

export interface MatchPlayer {
  /** auth uid, or "bot:<n>" for a bot. */
  id: string;
  name: string;
  bot: boolean;
  /**
   * Their fighter level (engine/content/fighter.ts), set when the match is made. Adds health in the
   * modes that play owned hands (rules.forceLevel null); draft modes play everyone at base health.
   * Absent reads as Level 1 (bots made before levels, matches stored before them).
   */
  level?: number;
  /**
   * A person's equipped Wanderer (engine/content/cosmetics.ts WANDERERS id), set when the match is
   * made. Looks only: the rules never read it. Absent for bots (drawn by their name) and in matches
   * stored before the Style screen.
   */
  wanderer?: string;
  /** That Wanderer's dyes (engine/content/cosmetics.ts DyeSet: dye ids, null as made). Absent when undyed. */
  dyes?: readonly [string | null, string | null, string | null];
  /** Their gear (engine/content/cosmetics.ts Gear: part ids by slot, starters left out). Absent when all starters. */
  gear?: Readonly<Partial<Record<"mask" | "back" | "weaponFinish" | "shieldFinish" | "diceSkin", string>>>;
}

export interface MatchConfig {
  id: string;
  mode: ModeId;
  /**
   * 32+ hex chars from a CSPRNG. Server-only until the match ends; the public commitment is its
   * SHA-256 (the server computes that; the engine never needs it). Never derived from time.
   */
  seed: string;
  contentVersion: string;
  players: Record<Seat, MatchPlayer>;
  /** Present for non-draft modes; a draft mode fills hands during the draft. */
  hands?: Record<Seat, Hand>;
  rules: MatchRules;
}

/**
 * Everything that can happen to a match. `now` is server epoch ms. The reducer is pure: the
 * same state and input always give the same next state and effects.
 */
export type MatchInput =
  | { type: "start"; now: number }
  /** `choice` indexes the offer currently shown to that seat. */
  | { type: "draft-pick"; seat: Seat; choice: number; now: number }
  | { type: "pick"; seat: Seat; action: BattleAction; now: number }
  /** A deadline passed: the AI picks for whoever is missing (draft: the auto-pick), playback ends. */
  | { type: "tick"; now: number }
  | { type: "forfeit"; seat: Seat; now: number };

/** What the server must do after a step: broadcast, store, schedule. */
export type MatchEffect =
  | { type: "draft-offer"; seat: Seat | "both"; round: number; offer: CardId[]; chooser?: Seat }
  | { type: "draft-done"; hands: Record<Seat, Hand> }
  | { type: "locked"; seat: Seat }
  | { type: "turn"; turn: number; outcome: TurnOutcome; playbackMs: number }
  | { type: "deadline"; at: number }
  | { type: "over"; winner: Seat; reason: OverReason };

/** How long the client needs to play a turn's events. engine/timeline.ts provides the real one. */
export type PlaybackFn = (outcome: TurnOutcome) => number;
