// How to play, in four short steps: keep one of two cards, meet the moves and the wait, play one
// turn, and see how a win scores. Shown on the first open, skippable at every step, and reopened
// from the draft's "How to play" button. It takes over the whole screen so nothing behind it can be
// tapped or seen.
//
// Next always works. The two steps a player can try (keep a card, play Attack) never block on that:
// pressing Next there does the step for them, shows what happened, and moves on by itself.
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import { ArrowRight, Hourglass, Swords, Trophy, X } from 'lucide-react';
import { fighterName, type FighterId } from '../../shared/daily/rival';
import { RIVAL, YOU } from '../../shared/daily/run';
import { MAX_TURNS, STRIKE_DAMAGE } from '../../shared/engine/turns';
import { SCORE } from '../../shared/daily/tuning';
import { Card } from '../card/Card';
import { MOVES, moveFace, type CardFace } from '../card/cardModel';
import { slotFace } from '../faces';
import { flyTo } from '../screens/fly';
import { turnLengthMs } from '../stage/duelShow';
import { HpBar, Portrait } from '../ui';
import { TUTORIAL_PAIR, TUTORIAL_TURN, TUTORIAL_WAIT_CARD } from './script';
import { TutorialStage } from './TutorialStage';
import '../screens/draft.css';
import './tutorial.css';

const STEPS = 4;

/** Step 3's scripted turns, in the stage's shape. */
const TURNS = [TUTORIAL_TURN.outcome];

/** The steps a player can try for themselves (keep a card, play Attack). Next does them too. */
const HANDS_ON: ReadonlySet<number> = new Set([0, 2]);

/**
 * After Next has done a step for the player, how long what happened stays up before the next step
 * (ms): time to read the two-line lesson. Pressing Next again moves on at once.
 */
const AUTO_HOLD_MS = 3200;

/** A hands-on step: not tried yet, playing out, or landed with its lesson showing. */
type Phase = 'idle' | 'busy' | 'done';

/** What Next calls to do a hands-on step for the player. */
type Doer = { run: () => void };

const HINTS: Record<number, string> = {
  0: 'Tap a card to keep it, or press Next.',
  2: 'Tap Attack to play it, or press Next.',
};

/** The longest step 3 waits for the 3D stage (ms) before going on without it, so Attack never hangs on a slow connection. */
const STAGE_WAIT_MS = 6000;

/** How far past a turn's time the tutorial waits (ms) before landing the turn itself: a stage that never loaded still teaches the turn. */
const TURN_LATE_MS = 2500;

/** Step 3's turn, at the duel's own pace: the fallback above waits this long plus TURN_LATE_MS. */
const TURN_MS = turnLengthMs(TUTORIAL_TURN.outcome, {
  hands: TUTORIAL_TURN.hands,
  maxHp: TUTORIAL_TURN.maxHp,
  before: { [YOU]: TUTORIAL_TURN.maxHp.you, [RIVAL]: TUTORIAL_TURN.maxHp.rival },
  reducedMotion: false,
});

export function Tutorial({ rival, onClose }: { rival: FighterId; onClose: () => void }) {
  const [step, setStep] = useState(0);
  const [phase, setPhase] = useState<Phase>('idle');
  // Next was pressed on a hands-on step the player had not tried: it plays itself, then moves on.
  const [auto, setAuto] = useState(false);
  const doer = useRef<Doer>(null);
  const name = fighterName(rival);
  const last = step === STEPS - 1;
  const handsOn = HANDS_ON.has(step);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const advance = useCallback(() => {
    if (step >= STEPS - 1) return onClose();
    setStep(step + 1);
    setPhase('idle');
    setAuto(false);
  }, [step, onClose]);

  // Next never waits for the player: on a hands-on step nobody has tried, it does the step.
  const next = () => {
    if (handsOn && phase === 'idle' && doer.current) {
      setAuto(true);
      doer.current.run();
    } else {
      advance();
    }
  };

  const moving = auto && phase === 'done';
  useEffect(() => {
    if (!moving) return;
    const t = window.setTimeout(advance, AUTO_HOLD_MS);
    return () => window.clearTimeout(t);
  }, [moving, advance]);

  const onStart = useCallback(() => setPhase('busy'), []);
  const onDone = useCallback(() => setPhase('done'), []);
  const hint = !handsOn ? '' : phase === 'idle' ? HINTS[step] : moving ? 'Moving on in a moment.' : '';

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
          {step === 0 && <KeepOne ref={doer} rival={rival} name={name} onStart={onStart} onDone={onDone} />}
          {step === 1 && <Moves />}
          {step === 2 && <OneTurn ref={doer} rival={rival} name={name} onStart={onStart} onDone={onDone} />}
          {step === 3 && <Scoring />}
        </div>
        <div className="tut-foot">
          <p className="tut-hint" aria-live="polite">
            {hint}
          </p>
          <button type="button" className="btn btn-wide btn-gold tut-next" onClick={next}>
            {last ? (
              <>
                <Swords className="btn-icon" aria-hidden="true" /> Start drafting
              </>
            ) : (
              <>
                Next <ArrowRight className="btn-icon" aria-hidden="true" />
              </>
            )}
            {/* Fills across the button while the lesson is held, so the wait has a visible end. */}
            {moving && <span className="tut-next-bar" style={{ animationDuration: `${AUTO_HOLD_MS}ms` }} aria-hidden="true" />}
          </button>
        </div>
      </div>
    </div>
  );
}

type HandsOnProps = { ref: Ref<Doer>; onStart: () => void; onDone: () => void };

/** Step 1: tap one of two cards; it flies to your side and the other flies to the rival's. */
function KeepOne({ rival, name, ref, onStart, onDone }: { rival: string; name: string } & HandsOnProps) {
  const [kept, setKept] = useState<number | null>(null);
  const [landed, setLanded] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const faces = TUTORIAL_PAIR.map((id) => slotFace(id, 0));
  // Moving on mid-flight unmounts this step: the cards in the air go with it and nothing lands late.
  const flights = useRef<{ live: boolean; cancel: (() => void)[] }>({ live: true, cancel: [] });
  useEffect(() => {
    const f = flights.current;
    f.live = true;
    return () => {
      f.live = false;
      f.cancel.forEach((c) => c());
    };
  }, []);

  const keep = (i: number) => {
    if (kept !== null) return;
    const q = (s: string) => root.current?.querySelector(s) ?? null;
    const a = flyTo(q(`[data-tut-offer="${i}"] .uc-card`), q('[data-tut-tray="you"]'), { lift: -10 });
    const b = flyTo(q(`[data-tut-offer="${1 - i}"] .uc-card`), q('[data-tut-tray="rival"]'), { delay: 140, lift: -30 });
    flights.current.cancel = [a.cancel, b.cancel];
    setKept(i);
    onStart();
    void Promise.all([a.done, b.done]).then(() => {
      if (!flights.current.live) return;
      setLanded(true);
      onDone();
    });
  };
  useImperativeHandle(ref, () => ({ run: () => keep(0) }));

  return (
    <div className="tut-step" ref={root}>
      <h2 className="display tut-title">Keep one, give one</h2>
      <p className="tut-text">Before each duel you and the {name} share out six pairs of cards. Pick the card you want. The other one goes to them.</p>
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
          <Hourglass aria-hidden="true" className="tut-inline-icon" /> Drafted cards hit harder, then <b>wait</b>: after you play one, it waits {waiting.restTotal} turn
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
 * Step 3: one scripted turn on the stage (TutorialStage.tsx). Tapping Attack (or Next) plays the
 * real engine outcome from script.ts (the rival Attacks too); when it lands, both health bars drop
 * and the lesson line shows. A ring turns over the stage until it has loaded, and a turn asked for
 * before then starts the moment it is in.
 */
function OneTurn({ rival, name, ref, onStart, onDone }: { rival: FighterId; name: string } & HandsOnProps) {
  const [wanted, setWanted] = useState(false);
  const [stageIn, setStageIn] = useState(false);
  const [landed, setLanded] = useState(false);
  const stageStep = wanted && stageIn ? 0 : -1;
  const attack = moveFace('strike');
  const { hands, maxHp, outcome } = TUTORIAL_TURN;
  const lost = { you: maxHp.you - outcome.hp[YOU], rival: maxHp.rival - outcome.hp[RIVAL] };
  const play = () => {
    if (wanted) return;
    setWanted(true);
    onStart();
  };
  useImperativeHandle(ref, () => ({ run: play }));
  const land = useCallback(() => {
    setLanded(true);
    onDone();
  }, [onDone]);
  const onStageReady = useCallback(() => setStageIn(true), []);
  useEffect(() => {
    if (stageIn) return;
    const t = window.setTimeout(() => {
      console.warn('[tutorial] the stage took over', STAGE_WAIT_MS, 'ms to load; going on without it');
      setStageIn(true);
    }, STAGE_WAIT_MS);
    return () => window.clearTimeout(t);
  }, [stageIn]);
  const playing = stageStep === 0 && !landed;
  useEffect(() => {
    if (!playing) return;
    const t = window.setTimeout(land, TURN_MS + TURN_LATE_MS);
    return () => window.clearTimeout(t);
  }, [playing, land]);
  return (
    <div className="tut-step">
      <h2 className="display tut-title">Play a turn</h2>
      <p className="tut-text">Try a turn against the {name}: play Attack.</p>
      <div className="tut-arena">
        <div className="tut-stage">
          <TutorialStage rival={rival} hands={hands} maxHp={maxHp} turns={TURNS} step={stageStep} onTurnEnd={land} onReady={onStageReady} />
          <div className="duel-loading tut-stage-loading" data-done={stageIn ? '' : undefined} role="status" aria-hidden={stageIn} aria-label="Loading the stage">
            <div className="duel-loading-ring" />
          </div>
          <Side who="you" label="You" max={maxHp.you} lost={lost.you} landed={landed} badge={<span className="dr-you-badge tut-you-badge">You</span>} />
          <Side who="rival" label={`The ${name}`} max={maxHp.rival} lost={lost.rival} landed={landed} badge={<Portrait fighter={rival} size={44} />} />
        </div>
        <div className="tut-play" data-played={wanted ? '' : undefined}>
          <Card face={attack} size="hand" state={wanted ? 'lifted' : 'ready'} onTap={wanted ? undefined : play} className={wanted ? 'flip-in' : undefined} />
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
