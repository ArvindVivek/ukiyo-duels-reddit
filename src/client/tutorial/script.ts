// The tutorial's fixed content, taken from a real draft on a fixed seed so the cards it shows are
// the game's own cards with their real numbers, and the same for every player.
import { draftRows, pickCard, pickedHand, RIVAL, rivalHand, startRun, YOU, YOUR_PICKS } from '../../shared/daily/run';
import { tournamentKit } from '../../shared/engine/kit';
import { seededRng } from '../../shared/engine/rng';
import { newFighter, resolveTurn, type BattleAction, type TurnOutcome } from '../../shared/engine/turns';
import type { CardId } from '../../shared/engine/types';
import { slotFace } from '../faces';

/** A fixed seed, so How to play shows the same first pair to everyone on every day. */
const SEED = 'ukiyo-tutorial';

const rows = draftRows(startRun(SEED));

/** Step 3's one turn, resolved by the real rules: you and the rival both Attack. The tutorial plays
 *  this outcome on the stage. */
export type TutorialTurn = {
  hands: { you: readonly CardId[]; rival: readonly CardId[] };
  maxHp: { you: number; rival: number };
  outcome: TurnOutcome;
};

function scriptTurn(): TutorialTurn {
  const run = startRun(SEED);
  for (let i = 0; i < YOUR_PICKS; i++) pickCard(run, 0);
  const hands = { you: pickedHand(run), rival: rivalHand(run) };
  // Both Attack. Each side loses exactly what the Attack card shows, and the lesson that you both
  // move at the same time comes for free. (A rival who tends heals 1 back and one who guards soaks
  // 1, so the hit would land smaller than the card says.)
  const you = newFighter(YOU, 'You', tournamentKit(hands.you));
  const rival = newFighter(RIVAL, 'Rival', tournamentKit(hands.rival));
  const maxHp = { you: you.maxHp, rival: rival.maxHp };
  const strike: BattleAction = { kind: 'strike' };
  const outcome = resolveTurn(you, rival, strike, strike, seededRng(SEED, 'turn'), 1);
  return { hands, maxHp, outcome };
}

export const TUTORIAL_TURN: TutorialTurn = scriptTurn();

/** Step 1's pair: the first round of the tutorial draft. */
export const TUTORIAL_PAIR: readonly [CardId, CardId] = rows[0].pair;

/** Step 2's example of a card that waits: the first card in the draft that rests after a play. */
export const TUTORIAL_WAIT_CARD: CardId =
  rows
    .filter((r) => r.kind === 'card')
    .flatMap((r, i) => r.pair.map((id) => ({ id, slot: i })))
    .find(({ id, slot }) => slotFace(id, slot).restTotal > 0)?.id ?? rows[0].pair[0];
