// Today's Rival: a named fighter (a look and a name only). Its hand comes from the pair draft,
// where it keeps the card you leave in your rounds and chooses in its own (see pairs.ts).
import { seededRng } from '../engine/rng';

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

export type Rival = { fighter: FighterId };

export function fighterName(id: string): string {
  return FIGHTERS.find((f) => f.id === id)?.name ?? 'Ronin';
}

/** The day's fighter, picked by the seed. */
export function rivalFighter(seed: string): FighterId {
  const i = Math.floor(seededRng(seed, 'rival-fighter')() * FIGHTERS.length);
  return FIGHTERS[i].id;
}

/** The day's rival: the same for everyone, from the seed alone. */
export function dayRival(seed: string): Rival {
  return { fighter: rivalFighter(seed) };
}
