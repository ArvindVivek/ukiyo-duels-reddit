// The pair draft (docs/REWORK.md "Draft"). Each round shows two like-for-like options: two weapons,
// two shields, two heals or two abilities. The chooser keeps one and the other side gets the other.
// The pairs are curated, not random: in a random pair one card is often plainly better, and then
// the round is not a choice. Every pair in PAIR_TABLE was measured by `npm run sim`
// (tests/sim/daily.sim.ts): taking either option moves the chooser's win rate by at most
// PAIR_MAX_EDGE. What decides a pick is the wait, the combo with the rest of the hand, and what
// the other card does for the rival. Method and numbers: docs/BALANCE.md.
import { autoChoice, DRAFT_ROUNDS, type DraftState } from '../engine/draft';
import { getItem } from '../engine/items';
import { seededRng, type Rng } from '../engine/rng';
import type { CardId } from '../engine/types';
import { HAND_CARD_SLOTS } from '../engine/types';

export type PairKind = 'weapon' | 'shield' | 'mend' | 'ability';

export type PairSpec = {
  kind: PairKind;
  ids: readonly [CardId, CardId];
  /** The trade-off, in plain words (for the balance doc and the curious). */
  why: string;
};

/**
 * The most either option of a pair may move the chooser's win rate, measured by the sim (4 points,
 * the owner's "no clearly better card"). A pair outside it is re-paired, never kept.
 */
export const PAIR_MAX_EDGE = 0.04;

/** Disjoint pairs (no card is in two), so a day's draft never repeats a card. */
export const PAIR_TABLE: readonly PairSpec[] = [
  // Weapons: quick and small against slow and big, or a plain hit against a status effect.
  { kind: 'weapon', ids: ['bow', 'katana'], why: 'A 5 that rests 3 and boosts your next hit on a crit, or a 6 that rests 5 and strikes twice.' },
  { kind: 'weapon', ids: ['tanto', 'sickle'], why: 'A quick 4 that strikes twice, or a 4 that rests longer but heals you on a hit.' },
  { kind: 'weapon', ids: ['naginata', 'viperfang'], why: 'A 5 through 1 guard that crits on a 5, or a 4 that poisons and heals you.' },
  { kind: 'weapon', ids: ['kanabo', 'dagger'], why: 'A slow 6 that poisons on a hit, or a quick 5 that crits on a 5.' },
  { kind: 'weapon', ids: ['spear', 'crossbow'], why: 'A 6 through 2 guard that rests 4, or a 7 through 1 guard that rests 5.' },
  { kind: 'weapon', ids: ['sword', 'leechblade'], why: 'A plain 6 that rests 4, or a 4 that rests 3 and heals you 2 on a hit.' },
  { kind: 'weapon', ids: ['frostblade', 'whip'], why: 'Two quick 4s: one slows their weapons and ignores guard, one poisons and lashes twice.' },
  // Shields: a quick small guard against a big slow one, and what a block does for you.
  { kind: 'shield', ids: ['doorplank', 'armor'], why: 'Block 9, or block 7 with a bigger next hit that hurts the attacker.' },
  { kind: 'shield', ids: ['gauntlets', 'strawhat'], why: 'Both rest 1: block 4 with a much bigger next hit, or block 5.' },
  { kind: 'shield', ids: ['ironshield', 'crate'], why: 'Block 5, rest 3 and hurt the attacker 2, or block 8 and rest 4.' },
  { kind: 'shield', ids: ['helmet', 'greatshield'], why: 'Block 8 with a bigger next hit, or block 9.' },
  { kind: 'shield', ids: ['ricesack', 'bambooguard'], why: 'Block 8 and rest 4, or block 5 and rest 1.' },
  { kind: 'shield', ids: ['buckler', 'spikeshield'], why: 'Block 6 and make their weapon rest longer, or block 4 sooner with a big next hit.' },
  // Heals: a quick small heal against a big slow one, or a heal now against healing over time.
  { kind: 'mend', ids: ['greentea', 'medbox'], why: 'Heal 5 and rest 1, or heal 8, block 2 and rest 3.' },
  { kind: 'mend', ids: ['herbs', 'ginseng'], why: 'Heal 5 and rest 2, or heal 6 and rest 4; both clear poison.' },
  { kind: 'mend', ids: ['peach', 'honeypot'], why: 'Heal 5 and rest 1, or heal 7 and rest 3; both clear poison.' },
  { kind: 'mend', ids: ['dango', 'misosoup'], why: 'Heal 4 plus 1 a turn for 4 turns, or heal 5 and clear poison.' },
  { kind: 'mend', ids: ['salve', 'onsenegg'], why: 'Heal 4 plus 1 a turn for 3 turns, or heal 4 and block 4.' },
  { kind: 'mend', ids: ['sake', 'gingertea'], why: 'Heal 3 plus 1 a turn for 6 turns, or a small heal that blocks 3 and clears poison.' },
  { kind: 'mend', ids: ['noodles', 'lotustea'], why: 'Heal 6, clear poison and rest 4, or heal 4 plus 1 a turn for 4 turns.' },
  // Abilities: one use a fight each; the pick is about the plan, not the size.
  { kind: 'ability', ids: ['secondwind', 'firecracker'], why: 'Ready every card and heal 3, or deal 5 right now through any guard.' },
  { kind: 'ability', ids: ['luckydie', 'smokebomb'], why: 'A Lucky Roll rolled twice, or every hit on you misses this turn and your cards ready sooner.' },
  { kind: 'ability', ids: ['whetstone', 'luckycharm'], why: 'A big hit now, or survive one blow that would finish you.' },
  { kind: 'ability', ids: ['warhorn', 'hexdoll'], why: 'Hit 1 harder all fight, or their hits land 3 less for 2 turns.' },
];

/**
 * The day's card rounds, one mix picked per day and shuffled. Every day has at least two weapon
 * rounds and never two shield or two heal rounds: a like-for-like split hands the rival the same
 * guard and heal you get, and the sim found days with two of those stall (median 11 turns, 30% of
 * fights reaching the 20-turn cap). These mixes keep the median at 7 turns (90th percentile 14).
 */
const CARD_MIXES: readonly (readonly PairKind[])[] = [
  ['weapon', 'weapon', 'shield', 'mend'],
  ['weapon', 'weapon', 'weapon', 'shield'],
  ['weapon', 'weapon', 'weapon', 'mend'],
];

function shuffle<T>(rng: Rng, xs: readonly T[]): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** The day's four card kinds, in round order: one of CARD_MIXES, shuffled. */
function cardKinds(rng: Rng): PairKind[] {
  const kinds = shuffle(rng, CARD_MIXES[Math.floor(rng() * CARD_MIXES.length)]);
  if (kinds.length !== HAND_CARD_SLOTS) throw new Error('cardKinds: wrong card round count');
  return kinds;
}

/**
 * The day's six pairs as an engine Give and Take draft: rounds 1-4 card pairs, 5-6 ability pairs.
 * The same seed always gives the same draft; which card of a pair is shown first is seeded too.
 */
export function dailyDraft(seed: string, table: readonly PairSpec[] = PAIR_TABLE): DraftState {
  const rng = seededRng(seed, 'pairs');
  const kinds: PairKind[] = [...cardKinds(rng), 'ability', 'ability'];
  const used = new Set<PairSpec>();
  const pairs = kinds.map((kind) => {
    const open = table.filter((p) => p.kind === kind && !used.has(p));
    const p = open[Math.floor(rng() * open.length)];
    used.add(p);
    return rng() < 0.5 ? [p.ids[0], p.ids[1]] : [p.ids[1], p.ids[0]];
  });
  if (pairs.length !== DRAFT_ROUNDS) throw new Error('dailyDraft: wrong round count');
  return { kind: 'give-take', round: 1, offers: { a: pairs, b: pairs }, picks: { a: [], b: [] } };
}

/** The rival's pick in its rounds (2, 4 and 6): deterministic, from the draft state alone. */
export function rivalChoice(draft: DraftState): number {
  return autoChoice(draft, 'b');
}

/** The pair's kind, from its cards (used by tests and the sim). */
export function kindOfCard(id: CardId): PairKind | null {
  const slot = getItem(id)?.slot;
  if (!slot) return null;
  return slot === 'special' ? 'ability' : slot;
}
