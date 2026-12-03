// Card faces and labels for card ids, outside the components so they stay plain functions.
import { TOURNAMENT_LEVEL } from '../shared/engine/content/modes';
import type { FighterState } from '../shared/engine/turns';
import type { CardId, HandCard } from '../shared/engine/types';
import { cardFace, type CardFace } from './card/cardModel';

/** Every card in a daily duel is level 6 and Gilded (the engine's tournament kit). */
export function handCard(id: CardId): HandCard {
  return { id, level: TOURNAMENT_LEVEL, gilded: true };
}

export function handFaces(ids: readonly CardId[], f: FighterState | null = null): CardFace[] {
  return ids.map((id, slot) => cardFace(handCard(id), slot, f));
}

export function portraitSrc(fighter: string): string {
  return `/portraits/${fighter}@2x.webp`;
}
