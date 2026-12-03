// Card faces and labels for card ids, outside the components so they stay plain functions.
import { TOURNAMENT_LEVEL } from '../shared/engine/content/modes';
import type { FighterState } from '../shared/engine/turns';
import type { CardId, HandCard } from '../shared/engine/types';
import { cardFace, kindOf, type CardFace } from './card/cardModel';

/** Every card in a daily duel is level 6 and Gilded (the engine's tournament kit). */
export function handCard(id: CardId): HandCard {
  return { id, level: TOURNAMENT_LEVEL, gilded: true };
}

export function handFaces(ids: readonly CardId[], f: FighterState | null = null): CardFace[] {
  return ids.map((id, slot) => cardFace(handCard(id), slot, f));
}

/** A drafted card's face, fresh: `slot` is the hand slot it fills (the draft round minus one). */
export function slotFace(id: CardId, slot: number): CardFace {
  return cardFace(handCard(id), slot);
}

export function portraitSrc(fighter: string): string {
  return `/portraits/${fighter}@2x.webp`;
}

/** The kind of a card in one plain word. */
export const KIND_WORD = { attack: 'Weapon', defend: 'Shield', heal: 'Healing', ability: 'Ability', luck: 'Ability' } as const;

export function kindWord(face: CardFace): string {
  return KIND_WORD[kindOf(face.glyph)];
}

/** The card's main number in words: "6 damage", "Blocks 4", "Heals 5"; null for an ability. */
export function powerLine(face: CardFace): string | null {
  if (face.value === null) return null;
  switch (kindOf(face.glyph)) {
    case 'attack':
      return `${face.value} damage`;
    case 'defend':
      return `Blocks ${face.value}`;
    case 'heal':
      return `Heals ${face.value}`;
    default:
      return `${face.value}`;
  }
}

/** How long the card waits after a play, in words ("No wait" for a card that never waits). */
export function waitLine(face: CardFace): string {
  if (face.value === null) return 'Once a fight';
  const n = face.restTotal;
  return n > 0 ? `Waits ${n} turn${n === 1 ? '' : 's'}` : 'No wait';
}

/**
 * The card's preview line in the draft's plain words: a "crit" is the bonus on a high roll of the
 * die, and a card that "rests" is one that waits before it can be played again (the tutorial's
 * term). The engine line itself stays as the duel shows it. Its no-break spaces (kept together for
 * the duel's one-line card) become plain spaces, since the draft wraps.
 */
export function plainEffect(preview: string): string {
  return preview
    .replace(/\s+/g, ' ')
    .replace(/crit on (\d)(?:-(\d))?: (\d+)/g, (_m, lo: string, hi: string | undefined, dmg: string) => (hi ? `roll ${lo} or ${hi}: ${dmg}` : `roll a ${lo}: ${dmg}`))
    .replace(/\brests\b/g, 'waits')
    .replace(/\bRests\b/g, 'Waits');
}

/** Preview parts the draft already shows as chips (power and wait), so the effect line skips them. */
const SHOWN_AS_CHIPS = [/^\d+ damage$/, /^Blocks \d+( this turn)?$/, /^Heals \d+$/, /^then waits \d+$/i, /^waits \d+ turns?$/i];

/**
 * What a card does beyond its power and its wait, in plain words, or null when that is all it does:
 * "6 damage · roll 5 or 6: 10 · then waits 5" becomes "On a die roll of 5 or 6: 10 damage."
 */
export function effectExtras(face: CardFace): string | null {
  const parts = plainEffect(face.preview)
    .split(' · ')
    .map((p) => p.trim().replace(/\.$/, ''))
    .filter((p) => p && !SHOWN_AS_CHIPS.some((re) => re.test(p)))
    .map((p) => p.replace(/^roll (?:a )?(.+?): (\d+)$/, (_m, roll: string, n: string) => `On a die roll of ${roll}: ${n} damage`))
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1));
  return parts.length ? `${parts.join('. ')}.` : null;
}
