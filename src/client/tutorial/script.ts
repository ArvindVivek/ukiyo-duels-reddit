// The tutorial's fixed content, taken from a real draft on a fixed seed so the cards it shows are
// the game's own cards with their real numbers, and the same for every player.
import { draftRows, startRun } from '../../shared/daily/run';
import type { CardId } from '../../shared/engine/types';
import { slotFace } from '../faces';

/** A fixed seed, so How to play shows the same first pair to everyone on every day. */
const SEED = 'ukiyo-tutorial';

const rows = draftRows(startRun(SEED));

/** Step 1's pair: the first round of the tutorial draft. */
export const TUTORIAL_PAIR: readonly [CardId, CardId] = rows[0].pair;

/** Step 2's example of a card that waits: the first card in the draft that rests after a play. */
export const TUTORIAL_WAIT_CARD: CardId =
  rows
    .filter((r) => r.kind === 'card')
    .flatMap((r, i) => r.pair.map((id) => ({ id, slot: i })))
    .find(({ id, slot }) => slotFace(id, slot).restTotal > 0)?.id ?? rows[0].pair[0];
