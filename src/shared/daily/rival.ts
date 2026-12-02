// Today's Rival: a named fighter with a fixed hand of six cards, played by the engine's policy.
// Day 1 (and any day nobody won the day before) uses a bot hand drafted with the engine's
// auto-pick from the day's seat-b offers. Otherwise it is the best winning hand of the day before,
// credited to the player who drafted it.
import { applyDraftPick, autoChoice, awaitingSeats, createDraft, draftHands, isDraftDone } from '../engine/draft';
import { getItem } from '../engine/items';
import { seededRng } from '../engine/rng';
import type { CardId } from '../engine/types';
import { HAND_SLOTS } from '../engine/types';

export const FIGHTERS = [
  { id: 'ronin', name: 'Ronin' },
  { id: 'kunoichi', name: 'Kunoichi' },
  { id: 'shrine-keeper', name: 'Shrine Keeper' },
  { id: 'sumo', name: 'Sumo' },
  { id: 'warrior-monk', name: 'Warrior Monk' },
  { id: 'kabuki-star', name: 'Kabuki Star' },
  { id: 'pearl-diver', name: 'Pearl Diver' },
  { id: 'tanuki-trickster', name: 'Tanuki Trickster' },
] as const;

export type FighterId = (typeof FIGHTERS)[number]['id'];

export type Rival = {
  fighter: FighterId;
  /** Six card ids in hand order: slots 0-3 cards, 4-5 abilities. */
  hand: CardId[];
  /** Reddit username (no "u/") of the player whose hand this is; null for the house hand. */
  author: string | null;
  /** The date that hand won on; null for the house hand. */
  fromDate: string | null;
};

export function fighterName(id: string): string {
  return FIGHTERS.find((f) => f.id === id)?.name ?? 'Ronin';
}

/** The day's fighter (its look and name only), picked by the seed. */
export function rivalFighter(seed: string): FighterId {
  const i = Math.floor(seededRng(seed, 'rival-fighter')() * FIGHTERS.length);
  return FIGHTERS[i].id;
}

/** Both seats drafted with the auto-pick; offers never depend on picks, so seat b's hand is fixed by the seed. */
export function autoDraftHands(seed: string): { a: CardId[]; b: CardId[] } {
  let draft = createDraft('pick3', seed);
  while (!isDraftDone(draft)) {
    for (const seat of awaitingSeats(draft)) draft = applyDraftPick(draft, seat, autoChoice(draft, seat)).draft;
  }
  const hands = draftHands(draft);
  const ids = (h: typeof hands.a) => h.map((c) => c?.id ?? '');
  return { a: ids(hands.a), b: ids(hands.b) };
}

export function fallbackRival(seed: string): Rival {
  return { fighter: rivalFighter(seed), hand: autoDraftHands(seed).b, author: null, fromDate: null };
}

/** A winning hand becomes tomorrow's rival, wearing tomorrow's fighter. */
export function communityRival(seed: string, hand: CardId[], author: string, fromDate: string): Rival {
  return { fighter: rivalFighter(seed), hand: [...hand], author, fromDate };
}

/** A stored rival read back from Redis, or null when it is not a playable one. */
export function parseRival(raw: unknown): Rival | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const hand = r.hand;
  if (!Array.isArray(hand) || hand.length !== HAND_SLOTS) return null;
  if (!hand.every((id) => typeof id === 'string' && getItem(id))) return null;
  if (!FIGHTERS.some((f) => f.id === r.fighter)) return null;
  return {
    fighter: r.fighter as FighterId,
    hand: hand as string[],
    author: typeof r.author === 'string' ? r.author : null,
    fromDate: typeof r.fromDate === 'string' ? r.fromDate : null,
  };
}
