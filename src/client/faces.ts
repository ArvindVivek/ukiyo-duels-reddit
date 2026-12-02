// Card faces and labels for card ids, outside the components so they stay plain functions.
import { TOURNAMENT_LEVEL } from '../shared/engine/content/modes';
import type { FighterState } from '../shared/engine/turns';
import type { CardId, HandCard } from '../shared/engine/types';
import type { Rival } from '../shared/daily/rival';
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

export function rivalCredit(rival: Rival): string {
  return rival.author ? `Drafted by u/${rival.author}` : 'House hand';
}
