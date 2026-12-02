// The duel. Each turn: tap a move to read it (it lifts), then Play. Both picks flip face up and the
// turn plays out beat by beat from the engine's own plan (playback.ts): captions in plain words,
// numbers that float off whoever they hit, and health bars that move with each beat.
import { useEffect, useMemo, useState } from 'react';
import { FastForward, Play } from 'lucide-react';
import type { DayState } from '../../shared/api';
import type { ShownPick } from '../../shared/engine/timeline';
import { fighterName } from '../../shared/daily/rival';
import { pickedHand, RIVAL, YOU } from '../../shared/daily/run';
import { Card } from '../card/Card';
import { cardFace, facePlayable, MOVES, moveFace, type CardFace, type CardState, type MoveKind } from '../card/cardModel';
import { pickName, playbackSteps, type Step } from '../playback';
import { handCard, handFaces } from '../faces';
import { HpBar, Portrait } from '../ui';
import type { RunController, Snapshot } from '../useRun';
import { Header } from './Header';

type Playing = { steps: Step[]; at: number; settled: Promise<void> };

/** A tappable duel choice with its name under it, so every tile says what it is. */
function Choice({ face, size, state, onTap }: { face: CardFace; size: 'move' | 'hand'; state: CardState; onTap: () => void }) {
  const off = state === 'resting' || state === 'disabled';
  return (
    <div className={`choice cs-${size}`} data-off={off ? '' : undefined}>
      <Card face={face} size="hand" className={size === 'move' ? 'cs-move' : undefined} state={state} onTap={onTap} />
      <span className="choice-name" aria-hidden="true">
        {face.name}
      </span>
    </div>
  );
}

export function Duel({ day, snap, ctl, onOver }: { day: DayState; snap: Snapshot; ctl: RunController; onOver: () => void }) {
  const { run } = snap;
  const you = run.you;
  const rival = run.rival;
  const rivalName = `the ${fighterName(day.rival.fighter)}`;
  const mine = pickedHand(run);
  const [lifted, setLifted] = useState<string | null>(null);
  const [playing, setPlaying] = useState<Playing | null>(null);

  // Steps advance on their own beat; the last one hands over to the result screen if the duel ended.
  useEffect(() => {
    if (!playing) return;
    if (playing.at >= playing.steps.length) {
      let live = true;
      void playing.settled.then(() => {
        if (!live) return;
        setPlaying(null);
        if (run.result) onOver();
      });
      return () => {
        live = false;
      };
    }
    const t = window.setTimeout(() => setPlaying((p) => (p ? { ...p, at: p.at + 1 } : p)), playing.steps[playing.at].ms);
    return () => window.clearTimeout(t);
  }, [playing, run, onOver]);

  const step = playing ? playing.steps[Math.min(playing.at, playing.steps.length - 1)] : null;
  const shownHp = step ? step.hp : { [YOU]: you?.hp ?? 0, [RIVAL]: rival?.hp ?? 0 };
  const caption = useMemo(() => {
    if (!playing) return null;
    for (let i = Math.min(playing.at, playing.steps.length - 1); i >= 0; i--) if (playing.steps[i].caption) return playing.steps[i].caption;
    return null;
  }, [playing]);
  const title = playing ? playing.steps.slice(0, playing.at + 1).find((s) => s.title)?.title ?? null : null;
  const picks = playing ? playing.steps.find((s) => s.picks)?.picks ?? null : null;

  if (!you || !rival) return null;

  const moves = MOVES.map((k) => moveFace(k, you));
  const hand = handFaces(mine, you);
  const all = [...moves, ...hand];
  const sel = all.find((f) => f.key === lifted) ?? null;
  const ready = (f: CardFace) => facePlayable(f, you);
  const canPlay = !playing && !snap.busy && !!sel && ready(sel);

  function play() {
    if (!sel?.action || !canPlay || !you || !rival) return;
    const r = ctl.play(sel.action);
    if (!r) return;
    setLifted(null);
    const steps = playbackSteps(r.played.outcome, r.played.before, { you: 'you', rival: rivalName }, { you, rival });
    setPlaying({ steps, at: 0, settled: r.settled });
  }

  function skip() {
    setPlaying((p) => (p ? { ...p, at: p.steps.length } : p));
  }

  const tap = (f: CardFace) => {
    if (playing) return;
    if (lifted === f.key && ready(f)) play();
    else setLifted(f.key);
  };
  const stateOf = (f: CardFace) => (f.key === lifted ? 'lifted' : f.rest > 0 ? 'resting' : ready(f) ? 'ready' : 'disabled');

  const pickFace = (p: ShownPick): CardFace => {
    if (p.action === 'card' && p.slot !== undefined) {
      const ids = p.by === YOU ? mine : run.rivalHand;
      return cardFace(handCard(ids[p.slot]), p.slot);
    }
    return moveFace(p.action as MoveKind);
  };
  const floatsFor = (side: string) =>
    step?.floats
      .filter((x) => x.side === side)
      .map((x, i) => (
        <span key={`${playing?.at}-${i}`} className="float" data-tone={x.tone} style={{ marginTop: i * 26 }}>
          {x.text}
        </span>
      ));
  const hitOn = (side: string) => !!step?.floats.some((x) => x.side === side && x.tone === 'hit');

  return (
    <div className="screen">
      <Header day={day} mode={snap.mode} />

      {/* The rival */}
      <div className="panel" style={{ position: 'relative', padding: 8, display: 'flex', gap: 10, alignItems: 'center' }}>
        {floatsFor(RIVAL)}
        <span key={`r-${playing?.at ?? 'idle'}`} className={hitOn(RIVAL) ? 'shake' : ''} style={{ display: 'inline-flex' }}>
          <Portrait fighter={day.rival.fighter} size={52} />
        </span>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 5 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <span className="display" style={{ fontSize: 19 }}>
              The {fighterName(day.rival.fighter)}
            </span>
            <span className="dim" style={{ fontSize: 13 }}>
              Turn {playing ? run.turn - 1 : run.turn}
            </span>
          </div>
          <HpBar hp={shownHp[RIVAL] ?? 0} max={rival.maxHp} label="Rival health" />
          <div style={{ display: 'flex', gap: 4 }} aria-label="Rival's hand">
            {handFaces(run.rivalHand, rival).map((f) => (
              <Card key={f.key} face={f} size="tile" state={f.rest > 0 ? 'resting' : 'ready'} />
            ))}
          </div>
        </div>
      </div>

      {/* The stage */}
      <div className="grow center" style={{ gap: 8, position: 'relative' }}>
        {picks ? (
          <div style={{ display: 'flex', gap: 22, alignItems: 'center' }}>
            {[YOU, RIVAL].map((side) => {
              const p = picks.find((x) => x.by === side);
              const mine = side === YOU;
              return (
                <div key={side} className={`center ${mine ? 'flip-in' : 'flip-in-late'}`} style={{ gap: 4 }}>
                  <span className="eyebrow" style={{ color: mine ? '#8fbaff' : '#ff8a8d', fontSize: 15 }}>
                    {mine ? 'You' : `The ${fighterName(day.rival.fighter)}`}
                  </span>
                  {p ? (
                    <Card face={pickFace(p)} size="reveal" className={mine ? undefined : 'rival-pick'} />
                  ) : (
                    <span className="uc-empty cs-reveal" style={{ width: 'var(--w)', height: 'calc(var(--w)*1.41)' }} />
                  )}
                  <span className="display" style={{ fontSize: 15, color: mine ? 'var(--hud-text)' : '#ffb1b3' }}>
                    {p ? pickName(p, mine ? you : rival) : ''}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="center" style={{ gap: 6 }}>
            <span className="display" style={{ fontSize: 40, color: 'var(--hud-dim)' }}>
              Turn {run.turn}
            </span>
            <p className="hint" style={{ maxWidth: 320, fontSize: 15, margin: 0 }}>
              {run.turn === 1 ? 'Pick a move below. The rival picks at the same time, then both flip.' : 'Your move.'}
            </p>
          </div>
        )}
        {title && (
          <div className="display pop-in gold" style={{ fontSize: 40 }}>
            {title}
          </div>
        )}
        <p key={caption ?? ''} aria-live="polite" className="caption pop-in">
          {caption ?? ''}
        </p>
        {playing && (
          <button type="button" className="chip-btn" style={{ position: 'absolute', right: 0, bottom: 0 }} onClick={skip}>
            <FastForward size={16} aria-hidden="true" /> Skip
          </button>
        )}
      </div>

      {/* You */}
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 8 }}>
        {floatsFor(YOU)}
        <span key={`y-${playing?.at ?? 'idle'}`} className={`display${hitOn(YOU) ? ' shake' : ''}`} style={{ fontSize: 17, color: '#8fbaff', display: 'inline-block' }}>
          You
        </span>
        <div style={{ flex: 1 }}>
          <HpBar hp={shownHp[YOU] ?? 0} max={you.maxHp} label="Your health" />
        </div>
      </div>

      <div role="group" aria-label="Moves" style={{ display: 'flex', gap: 10, justifyContent: 'center', opacity: playing ? 0.55 : 1 }}>
        {moves.map((f) => (
          <Choice key={f.key} face={f} size="move" state={stateOf(f)} onTap={() => tap(f)} />
        ))}
      </div>
      <div role="group" aria-label="Your cards" style={{ display: 'flex', gap: 4, justifyContent: 'space-between', opacity: playing ? 0.55 : 1 }}>
        {hand.map((f) => (
          <Choice key={f.key} face={f} size="hand" state={stateOf(f)} onTap={() => tap(f)} />
        ))}
      </div>

      <div style={{ display: 'flex', gap: 8, alignItems: 'stretch' }}>
        <div className="panel" style={{ flex: 1, padding: '6px 10px', fontSize: 14, lineHeight: 1.25, display: 'flex', alignItems: 'center', minHeight: 48 }}>
          {sel ? (
            <span>
              <strong>{sel.name}</strong>: {sel.preview}
            </span>
          ) : (
            <span className="dim">Tap a move or card to read it, then play it.</span>
          )}
        </div>
        {/* Waits, visibly, until a playable move is picked; then it pulses. */}
        <button type="button" className={canPlay ? 'btn btn-ready' : 'btn btn-wait'} disabled={!canPlay} onClick={play} style={{ minWidth: 108 }}>
          {canPlay ? (
            <>
              <Play className="btn-icon" aria-hidden="true" /> Play
            </>
          ) : playing ? (
            'Playing…'
          ) : sel ? (
            'Not ready'
          ) : (
            'Pick a move'
          )}
        </button>
      </div>
    </div>
  );
}
