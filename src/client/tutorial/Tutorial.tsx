// How to play, in four short steps a player does rather than reads: keep one of two cards, meet the
// moves and the wait, play one turn, and see how a win scores. Shown on the first open, skippable at
// every step, and reopened from the draft's "How to play" button. It takes over the whole screen so
// nothing behind it can be tapped.
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Hourglass, Swords, Trophy, X } from 'lucide-react';
import { fighterName } from '../../shared/daily/rival';
import { BASE_HP, MAX_TURNS, STRIKE_DAMAGE } from '../../shared/engine/turns';
import { SCORE } from '../../shared/daily/tuning';
import { Card } from '../card/Card';
import { MOVES, moveFace, type CardFace } from '../card/cardModel';
import { slotFace } from '../faces';
import { flyTo } from '../screens/fly';
import { HpBar, Portrait } from '../ui';
import { TUTORIAL_PAIR, TUTORIAL_WAIT_CARD } from './script';
import './tutorial.css';

const STEPS = 4;

export function Tutorial({ rival, onClose }: { rival: string; onClose: () => void }) {
  const [step, setStep] = useState(0);
  const name = fighterName(rival);
  const last = step === STEPS - 1;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const [ready, setReady] = useState(false);
  const next = () => {
    if (last) onClose();
    else {
      setStep(step + 1);
      setReady(false);
    }
  };
  // Steps 1 and 3 wait for the player to do the thing; 2 and 4 are ready at once.
  const canGo = step === 1 || step === 3 || ready;

  return (
    <div className="tut" role="dialog" aria-modal="true" aria-label="How to play">
      <div className="tut-sheet">
        <div className="tut-top">
          <span className="tut-dots" aria-label={`Step ${step + 1} of ${STEPS}`}>
            {Array.from({ length: STEPS }, (_, i) => (
              <span key={i} className="tut-dot" data-on={i <= step ? '' : undefined} />
            ))}
          </span>
          <button type="button" className="btn btn-ghost tut-skip" onClick={onClose}>
            Skip <X className="btn-icon" aria-hidden="true" />
          </button>
        </div>
        <div className="tut-body" key={step}>
          {step === 0 && <KeepOne rival={rival} name={name} onDone={() => setReady(true)} />}
          {step === 1 && <Moves />}
          {step === 2 && <OneTurn rival={rival} name={name} onDone={() => setReady(true)} />}
          {step === 3 && <Scoring />}
        </div>
        <div className="tut-foot">
          <button type="button" className={`btn btn-wide ${canGo ? 'btn-gold' : ''}`} disabled={!canGo} onClick={next}>
            {last ? (
              <>
                <Swords className="btn-icon" aria-hidden="true" /> Start drafting
              </>
            ) : canGo ? (
              <>
                Next <ArrowRight className="btn-icon" aria-hidden="true" />
              </>
            ) : step === 0 ? (
              'Tap a card to keep it'
            ) : (
              'Tap Attack to play it'
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Step 1: tap one of two cards; it flies to your side and the other flies to the rival's. */
function KeepOne({ rival, name, onDone }: { rival: string; name: string; onDone: () => void }) {
  const [kept, setKept] = useState<number | null>(null);
  const [landed, setLanded] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const faces = TUTORIAL_PAIR.map((id) => slotFace(id, 0));

  const keep = (i: number) => {
    if (kept !== null) return;
    const q = (s: string) => root.current?.querySelector(s) ?? null;
    const a = flyTo(q(`[data-tut-offer="${i}"] .uc-card`), q('[data-tut-tray="you"]'), { lift: -10 });
    const b = flyTo(q(`[data-tut-offer="${1 - i}"] .uc-card`), q('[data-tut-tray="rival"]'), { delay: 140, lift: -30 });
    setKept(i);
    void Promise.all([a.done, b.done]).then(() => {
      setLanded(true);
      onDone();
    });
  };

  return (
    <div className="tut-step" ref={root}>
      <h2 className="display tut-title">Keep one, give one</h2>
      <p className="tut-text">Before each duel you and the {name} share out six pairs of cards. Tap the card you want. The other one goes to them.</p>
      <Tray who="rival" rival={rival} label={`The ${name}`} face={landed && kept !== null ? faces[1 - kept] : null} />
      <div className="tut-pair">
        {faces.map((face, i) => (
          <div key={face.key + i} className="tut-offer" data-tut-offer={i} data-gone={kept !== null ? '' : undefined}>
            <Card face={face} size="draft" state={kept === i ? 'lifted' : 'ready'} onTap={kept === null ? () => keep(i) : undefined} />
          </div>
        ))}
      </div>
      <Tray who="you" rival={rival} label="You" face={landed && kept !== null ? faces[kept] : null} />
      <p className="tut-after" data-show={landed ? '' : undefined}>
        You choose three times and they choose three times. When they choose, you get the card they leave.
      </p>
    </div>
  );
}

function Tray({ who, rival, label, face }: { who: 'you' | 'rival'; rival: string; label: string; face: CardFace | null }) {
  return (
    <div className="tut-tray" data-who={who}>
      {who === 'rival' ? <Portrait fighter={rival} size={30} /> : <span className="tut-you">You</span>}
      <span className="tut-tray-label">{label}</span>
      <span className="tut-tray-slot" data-tut-tray={who}>
        {face ? <Card face={face} size="tile" className="pop-in" /> : <span className="tut-tray-empty" />}
      </span>
    </div>
  );
}

/** Step 2: the four moves that are always there, and a drafted card that waits after a play. */
function Moves() {
  const waiting: CardFace = { ...slotFace(TUTORIAL_WAIT_CARD, 0) };
  const resting: CardFace = { ...waiting, rest: waiting.restTotal };
  return (
    <div className="tut-step">
      <h2 className="display tut-title">One card a turn</h2>
      <p className="tut-text">Each turn you and the rival both play one card at the same time. These four are always in your hand:</p>
      <div className="tut-moves">
        {MOVES.map((k) => {
          const f = moveFace(k);
          return (
            <div key={k} className="tut-move">
              <Card face={f} size="hand" />
              <span className="tut-move-text">{MOVE_WORDS[k]}</span>
            </div>
          );
        })}
      </div>
      <div className="tut-wait">
        <div className="tut-wait-cards">
          <Card face={waiting} size="hand" />
          <ArrowRight aria-hidden="true" className="tut-wait-arrow" />
          <span className="tut-wait-hi">
            <Card face={resting} size="hand" />
          </span>
        </div>
        <p className="tut-text">
          <Hourglass aria-hidden="true" className="tut-inline-icon" /> Drafted cards hit harder, then <b>wait</b>: after you play one, it rests for {waiting.restTotal} turn
          {waiting.restTotal === 1 ? '' : 's'} (the number on it counts down) before you can play it again.
        </p>
      </div>
    </div>
  );
}

const MOVE_WORDS = {
  strike: `${STRIKE_DAMAGE} damage`,
  guard: 'Blocks 1 damage',
  tend: 'Heals 1 health',
  gamble: 'A big roll of the die, once a fight',
} as const;

/**
 * Step 3: one scripted turn. A 2D stand-in: the Attack card flips in and the rival loses health.
 * TODO(stage): mount the 3D stage here and play the scripted TurnOutcome (script.ts) through the
 * stage agent's replay API once it lands in src/client/stage/.
 */
function OneTurn({ rival, name, onDone }: { rival: string; name: string; onDone: () => void }) {
  const [played, setPlayed] = useState(false);
  const attack = moveFace('strike');
  const hp = played ? BASE_HP - STRIKE_DAMAGE : BASE_HP;
  const play = () => {
    if (played) return;
    setPlayed(true);
    onDone();
  };
  return (
    <div className="tut-step">
      <h2 className="display tut-title">Play a turn</h2>
      <p className="tut-text">Tap Attack to play it.</p>
      <div className="tut-arena">
        <div className="tut-fighter" data-hit={played ? '' : undefined}>
          <Portrait fighter={rival} size={88} />
          <span className="tut-fighter-name">The {name}</span>
          <HpBar hp={hp} max={BASE_HP} label={`The ${name}'s health`} />
          {played && <span className="tut-float">-{STRIKE_DAMAGE}</span>}
        </div>
        <div className="tut-play" data-played={played ? '' : undefined}>
          <Card face={attack} size="hand" state={played ? 'lifted' : 'ready'} onTap={played ? undefined : play} className={played ? 'flip-in' : undefined} />
        </div>
      </div>
      <p className="tut-after" data-show={played ? '' : undefined}>
        A hit! The bar is their <b>health</b>. Bring it to zero to win. If neither falls in {MAX_TURNS} turns, the one with more health left wins.
      </p>
    </div>
  );
}

/** Step 4: how a win scores, and the one scored try a day. */
function Scoring() {
  return (
    <div className="tut-step">
      <h2 className="display tut-title">
        <Trophy aria-hidden="true" className="tut-title-icon" /> How you score
      </h2>
      <ul className="tut-score">
        <li>
          <b>A win:</b> {SCORE.winBase.toLocaleString('en-US')} points, plus {SCORE.perHealthLeft} for each health point you have left and {SCORE.perTurnSaved} for each turn you win under {MAX_TURNS}.
        </li>
        <li>
          <b>A loss:</b> {SCORE.perDamageOnLoss} points for each damage you dealt.
        </li>
        <li>
          <b>One scored try a day.</b> Everyone gets the same six pairs and the same rival. After your try, practice rematches are free and not scored.
        </li>
      </ul>
    </div>
  );
}
