// The two draft modes (PLAN 4.2): Pick of Three and Give and Take. Pure and seeded: every offer
// is drawn when the draft is created, so a draft replays from its seed alone.
import { CARD_RARITY } from "./content/cards";
import { getItem, ITEMS } from "./items";
import { seededRng, type Rng } from "./rng";
import { HAND_ABILITY_SLOTS, HAND_CARD_SLOTS } from "./types";
import type { CardId, DraftKind, Hand, Rarity, Seat } from "./types";

/** One round per hand slot: rounds 1-4 fill the card slots, rounds 5-6 the ability slots. */
export const DRAFT_ROUNDS = HAND_CARD_SLOTS + HAND_ABILITY_SLOTS;
export const PICK3_OFFER_SIZE = 3;
export const PAIR_SIZE = 2;

/**
 * How often each rarity turns up in an offer, relative to the others. Rarity is how unusual a card
 * is, never how strong (PLAN 2.1), so this shapes variety only: at 8/4/2/1 a common is eight
 * times as likely as a legendary, so a legendary is a moment rather than a fixture, yet with 54
 * cards and 14 abilities in the pool every card still turns up within a few drafts. Tune here;
 * tests inject their own.
 */
export const RARITY_WEIGHTS: Readonly<Record<Rarity, number>> = { common: 8, rare: 4, epic: 2, legendary: 1 };

/**
 * The auto-pick's nudge toward a rounded hand: a hand with no weapon can only Attack for 2, so the
 * first card of each kind (weapon, shield, mend) is worth one coin more than its price.
 */
export const VARIETY_BONUS = 1;

export interface DraftTables {
  rarity: Readonly<Record<CardId, Rarity>>;
  weights: Readonly<Record<Rarity, number>>;
  /** Weapons, shields and mends: rounds 1-4. */
  cards: readonly CardId[];
  /** Rounds 5-6. */
  abilities: readonly CardId[];
}

/**
 * Cards never offered in a draft. Mirror Charm sends a hit back whole, and drafts (no shop price)
 * fill hands with big weapons, so drafted hands holding it won 65 % (draft sim, 2026-10-25). It
 * stays in Road Duels, where it is a rare Legendary.
 */
export const DRAFT_EXCLUDED: readonly CardId[] = ["mirrorcharm"];

const draftable = (i: (typeof ITEMS)[number]) => !i.base && !DRAFT_EXCLUDED.includes(i.id);

export const DRAFT_TABLES: DraftTables = {
  rarity: CARD_RARITY,
  weights: RARITY_WEIGHTS,
  cards: ITEMS.filter((i) => draftable(i) && i.slot !== "special").map((i) => i.id),
  abilities: ITEMS.filter((i) => draftable(i) && i.slot === "special").map((i) => i.id),
};

/**
 * Round r (1-based) fills hand slot r - 1 for both seats in both modes. `offers[seat][r - 1]` is
 * what that seat chooses from in round r: its own private three in Pick of Three, the shared open
 * pair in Give and Take (the same arrays for both seats). `picks[seat][r - 1]` is the index taken;
 * in Give and Take only the chooser picks, and the other seat's entry is -1.
 */
export interface DraftState {
  kind: DraftKind;
  /** The round being drafted, 1..DRAFT_ROUNDS; DRAFT_ROUNDS + 1 once the draft is done. */
  round: number;
  offers: Record<Seat, CardId[][]>;
  picks: Record<Seat, number[]>;
}

const SEATS: readonly Seat[] = ["a", "b"];
const other = (s: Seat): Seat => (s === "a" ? "b" : "a");

/** Give and Take: the chooser alternates a, b, a, b, a, b. */
export function giveTakeChooser(round: number): Seat {
  return round % 2 === 1 ? "a" : "b";
}

function isAbilityRound(round: number): boolean {
  return round > HAND_CARD_SLOTS;
}

/**
 * `count` distinct cards from `pool`, weighted by rarity, never one in `exclude`. A missing rarity
 * entry counts as common; a rarity weighted 0 is never offered.
 */
export function drawOffer(
  rng: Rng,
  pool: readonly CardId[],
  count: number,
  exclude: ReadonlySet<CardId>,
  tables: DraftTables = DRAFT_TABLES,
): CardId[] {
  const left = pool
    .filter((id) => !exclude.has(id))
    .map((id) => ({ id, w: tables.weights[tables.rarity[id] ?? "common"] }))
    .filter((c) => c.w > 0);
  if (left.length < count) throw new Error(`drawOffer: ${left.length} cards left, need ${count}`);
  const out: CardId[] = [];
  while (out.length < count) {
    const total = left.reduce((s, c) => s + c.w, 0);
    let r = rng() * total;
    let i = 0;
    while (i < left.length - 1 && r >= left[i].w) r -= left[i++].w;
    out.push(left[i].id);
    left.splice(i, 1);
  }
  return out;
}

/**
 * Draws the whole draft up front. No card is offered twice in one seat's draft (Pick of Three) or
 * in the whole draft (Give and Take), which is what keeps every offer clear of the hands it fills.
 */
export function createDraft(kind: DraftKind, seed: string, tables: DraftTables = DRAFT_TABLES): DraftState {
  const poolOf = (round: number) => (isAbilityRound(round) ? tables.abilities : tables.cards);
  const rounds = Array.from({ length: DRAFT_ROUNDS }, (_, i) => i + 1);
  if (kind === "pick3") {
    const offersOf = (seat: Seat): CardId[][] => {
      const seen = new Set<CardId>();
      return rounds.map((round) => {
        const offer = drawOffer(seededRng(seed, "draft", seat, round), poolOf(round), PICK3_OFFER_SIZE, seen, tables);
        offer.forEach((id) => seen.add(id));
        return offer;
      });
    };
    return { kind, round: 1, offers: { a: offersOf("a"), b: offersOf("b") }, picks: { a: [], b: [] } };
  }
  const seen = new Set<CardId>();
  const pairs = rounds.map((round) => {
    const pair = drawOffer(seededRng(seed, "draft", "pair", round), poolOf(round), PAIR_SIZE, seen, tables);
    pair.forEach((id) => seen.add(id));
    return pair;
  });
  return { kind, round: 1, offers: { a: pairs, b: pairs }, picks: { a: [], b: [] } };
}

export function isDraftDone(draft: DraftState): boolean {
  return draft.round > DRAFT_ROUNDS;
}

/** The seats that still owe a pick this round. */
export function awaitingSeats(draft: DraftState): Seat[] {
  if (isDraftDone(draft)) return [];
  if (draft.kind === "give-take") return [giveTakeChooser(draft.round)];
  return SEATS.filter((s) => draft.picks[s].length < draft.round);
}

/** What this seat is looking at this round (Give and Take: the open pair, for both seats). */
export function offerFor(draft: DraftState, seat: Seat): CardId[] {
  return isDraftDone(draft) ? [] : draft.offers[seat][draft.round - 1];
}

export function applyDraftPick(draft: DraftState, seat: Seat, choice: number): { draft: DraftState; error?: string } {
  if (isDraftDone(draft)) return { draft, error: "the draft is over" };
  if (!awaitingSeats(draft).includes(seat)) {
    return { draft, error: draft.kind === "give-take" ? "not your turn to choose" : "already picked this round" };
  }
  const offer = offerFor(draft, seat);
  if (!Number.isInteger(choice) || choice < 0 || choice >= offer.length) return { draft, error: "no such card in the offer" };
  if (draft.kind === "give-take") {
    const picks = { ...draft.picks, [seat]: [...draft.picks[seat], choice], [other(seat)]: [...draft.picks[other(seat)], -1] };
    return { draft: { ...draft, round: draft.round + 1, picks } };
  }
  const picks = { ...draft.picks, [seat]: [...draft.picks[seat], choice] };
  const roundDone = SEATS.every((s) => picks[s].length >= draft.round);
  return { draft: { ...draft, round: roundDone ? draft.round + 1 : draft.round, picks } };
}

/** Each seat's hand so far, at Level 1 and un-Gilded (the match applies its rules); open slots are null. */
export function draftHands(draft: DraftState): Record<Seat, Hand> {
  const hand = (seat: Seat): Hand =>
    Array.from({ length: DRAFT_ROUNDS }, (_, slot) => {
      const offer = draft.offers[seat][slot];
      let index = draft.picks[seat][slot];
      if (index === undefined) return null;
      // Give and Take: the seat that did not choose gets the card the chooser left.
      if (index === -1) index = PAIR_SIZE - 1 - draft.picks[other(seat)][slot];
      return { id: offer[index], level: 1, gilded: false };
    });
  return { a: hand("a"), b: hand("b") };
}

/** The auto-pick's worth of a card to a hand: its price (the power proxy), plus VARIETY_BONUS. */
export function draftCardScore(id: CardId, hand: Hand): number {
  const item = getItem(id);
  if (!item) return 0;
  const isFirstOfKind =
    item.slot !== "special" && !hand.some((c) => c && getItem(c.id)?.slot === item.slot);
  return item.price + (isFirstOfKind ? VARIETY_BONUS : 0);
}

/**
 * The pick a timeout makes (and the bots' draft): the best card for this hand. In Give and Take
 * it also counts what the other card is worth to the opponent, because they get it. -1 when this
 * seat owes no pick. Ties go to the first card shown.
 */
export function autoChoice(draft: DraftState, seat: Seat): number {
  if (!awaitingSeats(draft).includes(seat)) return -1;
  const hands = draftHands(draft);
  const offer = offerFor(draft, seat);
  const worth = (i: number): number =>
    draft.kind === "give-take"
      ? draftCardScore(offer[i], hands[seat]) - draftCardScore(offer[PAIR_SIZE - 1 - i], hands[other(seat)])
      : draftCardScore(offer[i], hands[seat]);
  let best = 0;
  for (let i = 1; i < offer.length; i++) if (worth(i) > worth(best)) best = i;
  return best;
}
