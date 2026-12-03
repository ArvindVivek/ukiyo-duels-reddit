// Before the duel: who the rival is and both drafted hands face up. Tap any card to read it.
// A phone and the compact layout (Reddit's desktop pop-up) stack rival, hands and the reading line
// in one column; a wide screen puts the rival on the left and the two hands on the right.
import { useState } from 'react';
import { Hourglass, Swords } from 'lucide-react';
import type { DayState } from '../../shared/api';
import { fighterName } from '../../shared/daily/rival';
import { pickedHand, rivalHand } from '../../shared/daily/run';
import { Card } from '../card/Card';
import { kindOf, type CardFace } from '../card/cardModel';
import { effectExtras, handFaces, kindWord, powerLine, waitLine } from '../faces';
import { useLayout } from '../layout';
import { Portrait } from '../ui';
import type { Snapshot } from '../useRun';
import { Header } from './Header';
import './draft.css';
import './screens.css';

export function Versus({ day, snap, onStart }: { day: DayState; snap: Snapshot; onStart: () => void }) {
  const { mode } = useLayout();
  const theirs = handFaces(rivalHand(snap.run));
  const mine = handFaces(pickedHand(snap.run));
  const [read, setRead] = useState<{ who: 'you' | 'rival'; key: string; face: CardFace } | null>(null);
  const name = fighterName(day.rival.fighter);

  const row = (faces: CardFace[], who: 'you' | 'rival') => (
    <section className="vs-hand" data-who={who}>
      <div className="eyebrow vs-hand-title">{who === 'you' ? 'Your hand' : `The ${name}'s hand`}</div>
      <div className="vs-row" role="group" aria-label={who === 'you' ? 'Your hand' : 'Their hand'}>
        {faces.map((f) => (
          <Card key={f.key} face={f} size="hand" state={read?.who === who && read.key === f.key ? 'lifted' : 'ready'} onTap={() => setRead({ who, key: f.key, face: f })} />
        ))}
      </div>
    </section>
  );

  return (
    <div className="screen vs fade-in" data-layout={mode}>
      <Header day={day} mode={snap.mode} />
      <div className="vs-body">
        <div className="vs-rival">
          <Portrait fighter={day.rival.fighter} size={mode === 'wide' ? 168 : mode === 'compact' ? 72 : 96} />
          <div className="center" style={{ gap: 2 }}>
            <span className="eyebrow">Today's rival</span>
            <h1 className="display vs-name">The {name}</h1>
            <span className="dim vs-sub">Their hand is the cards you gave them and the ones they kept.</span>
          </div>
        </div>
        <div className="vs-hands">
          {row(theirs, 'rival')}
          {row(mine, 'you')}
          <div className="panel vs-read" aria-live="polite">
            {read ? <Reading face={read.face} /> : <span className="hint vs-hint">Each turn you both pick a move at the same time. Bring their health to zero to win. Tap a card to read it.</span>}
          </div>
        </div>
      </div>
      <button type="button" className="btn btn-wide vs-start" onClick={onStart}>
        <Swords className="btn-icon" aria-hidden="true" /> Start the duel
      </button>
    </div>
  );
}

/** The tapped card in plain words: what it does, how long it waits, and any bonus. */
function Reading({ face }: { face: CardFace }) {
  const power = powerLine(face);
  const extras = effectExtras(face);
  return (
    <div className="vs-reading">
      <div className="vs-reading-head">
        <strong className="vs-reading-name">{face.name}</strong>
        <span className="dr-stat dr-stat-strong" data-kind={kindOf(face.glyph)}>
          {power ?? kindWord(face)}
        </span>
        <span className="dr-stat">
          {power && <Hourglass aria-hidden="true" />} {waitLine(face)}
        </span>
      </div>
      {extras && <p className="dr-effect">{extras}</p>}
      {face.gildedText && <p className="dr-bonus">Bonus: {face.gildedText}</p>}
    </div>
  );
}
