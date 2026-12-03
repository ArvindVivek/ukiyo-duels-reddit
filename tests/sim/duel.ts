// A bare duel for the balance sims: two six-card hands fight to the end with the engine policy,
// with the same seeded dice and move noise the live run uses. Skips the draft and the run log, so
// the pair matrix can afford hundreds of thousands of fights.
import { tournamentKit } from '../../src/shared/engine/kit';
import { chooseAction } from '../../src/shared/engine/policy';
import { seededRng, turnRng } from '../../src/shared/engine/rng';
import { newFighter, resolveTurn } from '../../src/shared/engine/turns';
import type { CardId } from '../../src/shared/engine/types';

export type DuelOpts = { fightSeed: string; who: string; youTemp: number; rivalTemp: number; rivalLook?: number };

/** True when hand `you` wins; `turns` is how long it lasted. */
export function duel(you: CardId[], rival: CardId[], o: DuelOpts): { won: boolean; turns: number } {
  const a = newFighter('you', 'You', tournamentKit(you));
  const b = newFighter('rival', 'Rival', tournamentKit(rival));
  for (let turn = 1; ; turn++) {
    const actA = chooseAction(a, b, seededRng(o.fightSeed, 'player', o.who, turn), o.youTemp);
    const actB = chooseAction(b, a, seededRng(o.fightSeed, 'rival', turn), o.rivalTemp, o.rivalLook ?? 0);
    const out = resolveTurn(a, b, actA, actB, turnRng(o.fightSeed, turn), turn);
    if (out.over) return { won: out.winnerId === 'you', turns: turn };
  }
}
