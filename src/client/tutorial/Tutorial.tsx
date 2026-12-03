// How to play, in four short steps a player does rather than reads: keep one of two cards, meet the
// moves and the wait, play one turn, and see how a win scores. Shown on the first open, skippable at
// every step, and reopened from the draft's "How to play" button. It takes over the whole screen so
// nothing behind it can be tapped.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Hourglass, Swords, Trophy, X } from 'lucide-react';
import { fighterName, type FighterId } from '../../shared/daily/rival';
import { RIVAL, YOU } from '../../shared/daily/run';
import { MAX_TURNS, STRIKE_DAMAGE } from '../../shared/engine/turns';
import { SCORE } from '../../shared/daily/tuning';
import { Card } from '../card/Card';
import { MOVES, moveFace, type CardFace } from '../card/cardModel';
import { slotFace } from '../faces';
import { flyTo } from '../screens/fly';
import { HpBar, Portrait } from '../ui';
import { TUTORIAL_PAIR, TUTORIAL_TURN, TUTORIAL_WAIT_CARD } from './script';
import { TutorialStage } from './TutorialStage';
import '../screens/draft.css';
import './tutorial.css';

const STEPS = 4;

/** Step 3's scripted turns, in the stage's shape. */
const TURNS = [TUTORIAL_TURN.outcome];

export function Tutorial({ rival, onClose }: { rival: FighterId; onClose: () => void }) {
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
 * Step 3: one scripted turn on the stage (TutorialStage.tsx). Tapping Attack plays the real engine
 * outcome from script.ts (the rival Attacks too); when it lands, both health bars drop and the
 * lesson line shows.
 */
function OneTurn({ rival, name, onDone }: { rival: FighterId; name: string; onDone: () => void }) {
  const [stageStep, setStageStep] = useState(-1);
  const [landed, setLanded] = useState(false);
  const played = stageStep >= 0;
  const attack = moveFace('strike');
  const { hands, maxHp, outcome } = TUTORIAL_TURN;
  const lost = { you: maxHp.you - outcome.hp[YOU], rival: maxHp.rival - outcome.hp[RIVAL] };
  const play = () => {
    if (!played) setStageStep(0);
  };
  const onTurnEnd = useCallback(() => {
    setLanded(true);
    onDone();
  }, [onDone]);
  return (
    <div className="tut-step">
      <h2 className="display tut-title">Play a turn</h2>
      <p className="tut-text">Tap Attack to play it.</p>
      <div className="tut-arena">
        <div className="tut-stage">
          <TutorialStage rival={rival} hands={hands} maxHp={maxHp} turns={TURNS} step={stageStep} onTurnEnd={onTurnEnd} />
          <Side who="you" label="You" max={maxHp.you} lost={lost.you} landed={landed} badge={<span className="dr-you-badge tut-you-badge">You</span>} />
          <Side who="rival" label={`The ${name}`} max={maxHp.rival} lost={lost.rival} landed={landed} badge={<Portrait fighter={rival} size={44} />} />
        </div>
        <div className="tut-play" data-played={played ? '' : undefined}>
          <Card face={attack} size="hand" state={played ? 'lifted' : 'ready'} onTap={played ? undefined : play} className={played ? 'flip-in' : undefined} />
        </div>
      </div>
      <p className="tut-after" data-show={landed ? '' : undefined}>
        You both moved at once, so you both hit. The bar is <b>health</b>: bring theirs to zero to win. After {MAX_TURNS} turns, more health left wins.
      </p>
    </div>
  );
}

/** One side's health panel over the stage: who it is, the bar, and the hit floating up when it lands. */
function Side({ who, label, max, lost, landed, badge }: { who: 'you' | 'rival'; label: string; max: number; lost: number; landed: boolean; badge: ReactNode }) {
  return (
    <div className="tut-fighter" data-who={who} data-hit={landed ? '' : undefined}>
      {badge}
      <div className="tut-fighter-hud">
        <span className="tut-fighter-name">{label}</span>
        <HpBar hp={landed ? max - lost : max} max={max} label={`${who === 'you' ? 'Your' : `${label}'s`} health`} />
      </div>
      {landed && <span className="tut-float">-{lost}</span>}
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
