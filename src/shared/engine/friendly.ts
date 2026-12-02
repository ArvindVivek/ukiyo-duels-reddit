/**
 * Friendly's open hand (owner, 2026-11-07): a Friendly duel plays at tournament standard (Level 6,
 * every card Gilded, 25 health), and each player builds the hand from every card in the game, owned
 * or not, so the fight is even and the true strongest cards and pairs can show. The rules are the
 * saved hand's (server/economy.ts handProblem) without the two that come from a collection: owning
 * the card and the Gilded limit. The server checks a chosen hand with this; the Friendly hand screen
 * uses the same words, so a hand it lets you build is never refused.
 */
import { CARD_RARITY, STARTER_CARDS } from "./content/cards";
import { TOURNAMENT_LEVEL } from "./content/modes";
import { getItem } from "./items";
import { HAND_CARD_SLOTS, HAND_SLOTS, type CardId, type Hand } from "./types";

/** Every collectible card (all 68): the starters and everything the Road unlocks. */
export const FRIENDLY_POOL: readonly CardId[] = Object.keys(CARD_RARITY).filter((id) => {
  const item = getItem(id);
  return !!item && !item.base;
});

const IN_POOL = new Set(FRIENDLY_POOL);

/** The open hand before a player builds one: the starter cards, in their slots (a test checks it). */
export const DEFAULT_OPEN_HAND: readonly (CardId | null)[] = [...STARTER_CARDS];

/** Why an open hand can't be played, in plain English, or null when it is fine. */
export function openHandProblem(cards: readonly (CardId | null)[]): string | null {
  if (cards.length !== HAND_SLOTS) return "A hand has six slots.";
  const seen = new Set<CardId>();
  for (let i = 0; i < cards.length; i++) {
    const id = cards[i];
    if (id === null) continue;
    const item = getItem(id);
    if (!item || !IN_POOL.has(id)) return "That hand has a card that isn't in the game.";
    if (seen.has(id)) return `${item.name} can only be in a hand once.`;
    seen.add(id);
    const ability = item.slot === "special";
    if (i < HAND_CARD_SLOTS && ability) return `${item.name} is an ability, so it goes in one of the last two slots.`;
    if (i >= HAND_CARD_SLOTS && !ability) return `${item.name} isn't an ability, so it goes in one of the first four slots.`;
  }
  if (seen.size === 0) return "Put at least one card in your hand.";
  return null;
}

/** The hand a checked open hand plays: every card at tournament level and Gilded (the rules force both too). */
export function openHand(cards: readonly (CardId | null)[]): Hand {
  return cards.map((id) => (id ? { id, level: TOURNAMENT_LEVEL, gilded: true } : null));
}
