// The pair draft: six rounds of "keep one of two, the other goes to the rival". You choose in
// rounds 1, 3 and 5, the rival in 2, 4 and 6. Rounds 1-4 fill the card slots, 5-6 the abilities.
// Tap a card to read it (it lifts and its full line shows below), then take it.
import { useState } from 'react';
import { Check } from 'lucide-react';
import { HAND_CARD_SLOTS, HAND_SLOTS } from '../../shared/engine/types';
import { currentPair, draftRows, pickedHand, YOUR_PICKS } from '../../shared/daily/run';
import { fighterName } from '../../shared/daily/rival';
import type { DayState } from '../../shared/api';
import { Card, EmptySlot } from '../card/Card';
import { cardFace, kindOf } from '../card/cardModel';
import { handCard, handFaces } from '../faces';
import { Portrait } from '../ui';
import type { RunController, Snapshot } from '../useRun';
import { Header } from './Header';

const KIND_WORD = { attack: 'Weapon', defend: 'Shield', heal: 'Healing', ability: 'Ability', luck: 'Ability' } as const;

export function Draft({ day, snap, ctl }: { day: DayState; snap: Snapshot; ctl: RunController }) {
  const { run } = snap;
  const round = run.draft.round;
  const myPick = run.log.picks.length + 1;
  const rivalLast = draftRows(run).filter((r) => r.chooser === 'rival' && r.taken !== null).at(-1);
  const offer = currentPair(run);
  const faces = offer.map((id) => cardFace(handCard(id), round - 1));
  const [chosen, setChosen] = useState<{ round: number; i: number }>({ round, i: 0 });
  const sel = chosen.round === round ? chosen.i : 0;
  const face = faces[sel];
  const ability = round > HAND_CARD_SLOTS;
  // The heading counts your three picks; the chip says which hand slot this round fills.
  const kind = ability ? `Ability ${round - HAND_CARD_SLOTS} of ${HAND_SLOTS - HAND_CARD_SLOTS}` : `Card ${round} of ${HAND_CARD_SLOTS}`;
  const picked = handFaces(pickedHand(run));

  return (
    <div className="screen fade-in" key={round}>
      <Header day={day} mode={snap.mode} />
      {/* Heading, offer, details and hand spread through the height so nothing floats in a void. */}
      <div className="grow" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-evenly', gap: 10, minHeight: 0 }}>
      <div className="center" style={{ gap: 4 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <h1 className="display" style={{ fontSize: 32, margin: 0 }}>
            Pick {myPick} of {YOUR_PICKS}
          </h1>
          <span className="chip" style={ability ? { background: 'var(--hud-gold)', color: 'var(--ink-line)', borderColor: 'var(--hud-gold)' } : undefined}>
            {kind}
          </span>
        </div>
        <p className="hint" style={{ margin: 0, fontSize: 15 }}>
          {ability ? 'Abilities are special moves. Each one plays once a fight.' : 'Keep one. The rival gets the other. Tap a card to read it.'}
        </p>
        {rivalLast && rivalLast.taken !== null && (
          <p className="hint" style={{ margin: 0, fontSize: 15 }}>
            The rival kept {cardFace(handCard(rivalLast.pair[rivalLast.taken]), rivalLast.round - 1).name} and gave you{' '}
            {cardFace(handCard(rivalLast.pair[1 - rivalLast.taken]), rivalLast.round - 1).name}.
          </p>
        )}
      </div>

      <div className="center" style={{ gap: 12 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', paddingTop: 10 }} role="group" aria-label="Cards on offer">
          {faces.map((f, i) => (
            <Card key={`${round}-${f.art}`} face={f} size="draft" state={i === sel ? 'lifted' : 'ready'} onTap={() => setChosen({ round, i })} />
          ))}
        </div>

        <div className="panel" style={{ width: '100%', padding: '10px 14px', minHeight: 92 }} aria-live="polite">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between' }}>
            <span className="display" style={{ fontSize: 24 }}>
              {face?.name}
            </span>
            {face && <span className="chip">{KIND_WORD[kindOf(face.glyph)]}</span>}
          </div>
          <p style={{ margin: '4px 0 0', fontSize: 17, lineHeight: 1.3 }}>{face?.preview}</p>
          {face?.gildedText && (
            <p className="gold" style={{ margin: '4px 0 0', fontSize: 14, lineHeight: 1.3 }}>
              Gilded bonus: {face.gildedText}
            </p>
          )}
        </div>

        <button type="button" className="btn btn-wide" disabled={snap.busy || !face} onClick={() => void ctl.pick(sel)}>
          <Check className="btn-icon" aria-hidden="true" /> Take {face?.name}
        </button>
      </div>

      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
          <span className="eyebrow">Your hand</span>
          <span className="eyebrow" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            vs {fighterName(day.rival.fighter)} <Portrait fighter={day.rival.fighter} size={24} />
          </span>
        </div>
        <div style={{ display: 'flex', gap: 6, justifyContent: 'space-between' }}>
          {Array.from({ length: HAND_SLOTS }, (_, slot) =>
            picked[slot] ? (
              <Card key={slot} face={picked[slot]} size="hand" className="pop-in" />
            ) : (
              <EmptySlot key={slot} ability={slot >= HAND_CARD_SLOTS} size="hand" />
            ),
          )}
        </div>
      </div>
      </div>
    </div>
  );
}
