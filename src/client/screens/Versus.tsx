// Before the duel: who the rival is, whose hand it plays, and both hands face up. Tap any card to read it.
import { useState } from 'react';
import { Swords } from 'lucide-react';
import type { DayState } from '../../shared/api';
import { fighterName } from '../../shared/daily/rival';
import { pickedHand } from '../../shared/daily/run';
import { Card } from '../card/Card';
import type { CardFace } from '../card/cardModel';
import { handFaces, rivalCredit } from '../faces';
import { Portrait } from '../ui';
import type { Snapshot } from '../useRun';
import { Header } from './Header';

export function Versus({ day, snap, onStart }: { day: DayState; snap: Snapshot; onStart: () => void }) {
  const theirs = handFaces(day.rival.hand);
  const mine = handFaces(pickedHand(snap.run));
  const [read, setRead] = useState<CardFace | null>(null);
  const row = (faces: CardFace[], who: string) => (
    <div style={{ display: 'flex', gap: 6, justifyContent: 'space-between' }} role="group" aria-label={who}>
      {faces.map((f) => (
        <Card key={f.key} face={f} size="hand" state={read === f ? 'lifted' : 'ready'} onTap={() => setRead(f)} />
      ))}
    </div>
  );

  return (
    <div className="screen fade-in">
      <Header day={day} mode={snap.mode} />
      <div className="grow center" style={{ gap: 10 }}>
        <Portrait fighter={day.rival.fighter} size={112} />
        <div className="center" style={{ gap: 2 }}>
          <span className="eyebrow">Today's rival</span>
          <h1 className="display" style={{ fontSize: 34, margin: 0 }}>
            The {fighterName(day.rival.fighter)}
          </h1>
          <span className="dim" style={{ fontSize: 15 }}>
            {rivalCredit(day.rival)}
            {day.rival.author ? ", yesterday's best winning hand" : ''}
          </span>
        </div>
        <div style={{ width: '100%' }}>
          <div className="eyebrow" style={{ marginBottom: 4 }}>
            Their hand
          </div>
          {row(theirs, 'Their hand')}
        </div>
        <div style={{ width: '100%' }}>
          <div className="eyebrow" style={{ marginBottom: 4 }}>
            Your hand
          </div>
          {row(mine, 'Your hand')}
        </div>
        <div className="panel" style={{ width: '100%', padding: '8px 12px', minHeight: 58 }} aria-live="polite">
          {read ? (
            <>
              <strong style={{ fontSize: 16 }}>{read.name}</strong>
              <span style={{ fontSize: 15 }}>: {read.preview}</span>
            </>
          ) : (
            <span className="hint" style={{ display: 'block', textAlign: 'left' }}>
              Each turn you both pick a move at the same time. Bring their health to zero to win. Tap a card to read it.
            </span>
          )}
        </div>
      </div>
      <button type="button" className="btn btn-wide" onClick={onStart}>
        <Swords className="btn-icon" aria-hidden="true" /> Start the duel
      </button>
    </div>
  );
}
