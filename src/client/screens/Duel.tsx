// The duel. The 3D stage fills the screen behind a HUD in three bands that never overlap: the
// rival on top (health and their six cards), the stage window in the middle (the played cards,
// floating numbers and big titles), and you at the bottom (a caption band, your cards, the four
// moves, and Play). Each turn is the stage director's cue plan on one clock (stage/clock.ts): the
// 3D fighters and this HUD both read it, so a number pops as the blow lands. Every turn has Skip.
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { FastForward, Play } from 'lucide-react';
import type { DayState } from '../../shared/api';
import { fighterName } from '../../shared/daily/rival';
import { pickedHand, RIVAL, rivalHand as rivalHandOf, YOU } from '../../shared/daily/run';
import type { BattleAction } from '../../shared/engine/turns';
import { Card, CardBack } from '../card/Card';
import { cardFace, facePlayable, kindOf, MOVES, moveFace, type CardFace, type CardState } from '../card/cardModel';
import { Glyph } from '../card/Glyph';
import { handCard, handFaces } from '../faces';
import { useLayout } from '../layout';
import { HpBar, Portrait } from '../ui';
import type { RunController, Snapshot } from '../useRun';
import { createPlayback } from '../stage/clock';
import type { Playback, Quality, Side, StageWindow } from '../stage/contracts';
import { planIntro } from '../stage/director';
import { arenaFor, stageFighters, statusesFor, TURN_BUDGET_MS, turnPlayback } from '../stage/duelShow';
import { createHudStore, EMPTY_PLAY, NUMBER_MS, REVEAL_HOLD_MS, TITLE_TEXT, type HudPlay, type ShownDie, type ShownNumber } from '../stage/hudPlay';
import { hasWebGL } from '../stage/webgl';

const BattleStage = lazy(() => import('../stage/BattleStage'));

/** The longest the loader waits for the stage: a slow connection still gets its duel, models arriving late. */
const STAGE_WAIT_MS = 10000;

/** The clock's real time, read only in handlers and callbacks. */
const now = () => performance.now();

/** How long the knockout's last frame holds before the result screen, unless skipped. */
const END_HOLD_MS = 900;
/** Below this frame rate the stage steps its quality down a notch (checked once a second). */
const SLOW_FPS = 20;
/** How far past its budget a turn may run (a slow device) before it lands as if skipped. */
const LATE_GRACE_MS = 1500;

type Showing = {
  playback: Playback;
  /** The intro before turn 1 plays while you pick; a turn locks the hand until it ends. */
  intro: boolean;
  settled: Promise<void>;
  before: Record<string, number>;
  /** Where your played card flew from (its rect in the hand), for the fly-in. */
  from: DOMRect | null;
  /** Where the rival's card flew from: its tile for a played card, the tile row for a move. */
  rivalFrom: DOMRect | null;
};

const NO_SUB = () => () => {};
const NO_PLAY = (): HudPlay => EMPTY_PLAY;

function useHud(playback: Playback | null): HudPlay {
  const store = useMemo(() => (playback ? createHudStore(playback) : null), [playback]);
  return useSyncExternalStore(store?.subscribe ?? NO_SUB, store?.get ?? NO_PLAY, NO_PLAY);
}

function useReducedMotion(): boolean {
  const [reduced] = useState(() => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  return reduced;
}

/** High quality (up to 2x pixel ratio) on a roomy device, medium on a small or weak one. */
function pickQuality(): Quality {
  const cores = navigator.hardwareConcurrency ?? 4;
  return cores >= 6 ? 'high' : 'medium';
}

/** A hand card with its whole name under it (wrapping, never cut off). */
function Choice({ face, state, onTap }: { face: CardFace; state: CardState; onTap: () => void }) {
  const off = state === 'resting' || state === 'disabled';
  return (
    <div className="choice cs-hand" data-face={face.key} data-off={off ? '' : undefined}>
      <Card face={face} size="hand" state={state} onTap={onTap} />
      <span className="choice-name" aria-hidden="true">
        {face.name}
      </span>
    </div>
  );
}

/** One of the four always-there moves: a compact button in its kind's color. */
function MoveChip({ face, state, onTap }: { face: CardFace; state: CardState; onTap: () => void }) {
  return (
    <button
      type="button"
      className="move-chip"
      data-face={face.key}
      data-kind={kindOf(face.glyph)}
      data-state={state}
      aria-pressed={state === 'lifted'}
      aria-label={`${face.name}. ${face.preview}`}
      onClick={onTap}
    >
      <span className="move-chip-top">
        <Glyph kind={face.glyph} className="move-chip-glyph" />
        {face.value !== null && <span className="move-chip-num">{face.value}</span>}
      </span>
      <span className="move-chip-name">{face.spent ? 'Used' : face.name}</span>
    </button>
  );
}

function FloatNum({ n }: { n: ShownNumber }) {
  const dx = ((n.id * 37) % 70) - 35;
  const text = n.tone === 'heal' ? `+${n.value}` : n.tone === 'block' ? `${n.value}` : `-${n.value}`;
  return (
    <span className="dn" data-tone={n.tone} style={{ left: `calc(50% + ${dx}px)`, '--dn-ms': `${NUMBER_MS}ms` } as CSSProperties}>
      {text}
      {n.tone === 'block' && <small> blocked</small>}
      {n.tone === 'crit' && <small> crit</small>}
      {n.tag === 'twin' && <small> twin</small>}
    </span>
  );
}

/** Numbers expire on their own clock: kept in state by id, dropped when their float ends. */
function Numbers({ list, side }: { list: ShownNumber[]; side: Side }) {
  const [gone, setGone] = useState<ReadonlySet<number>>(new Set());
  const live = list.filter((n) => n.side === side && !gone.has(n.id));
  useEffect(() => {
    if (live.length === 0) return;
    const t = window.setTimeout(() => setGone((g) => new Set([...g, ...live.map((n) => n.id)])), NUMBER_MS);
    return () => window.clearTimeout(t);
  }, [live]);
  return (
    <div className="dn-lane" data-side={side} aria-hidden="true">
      {live.map((n) => (
        <FloatNum key={n.id} n={n} />
      ))}
    </div>
  );
}

const PIPS: Record<number, [number, number][]> = {
  1: [[20, 20]],
  2: [[12, 12], [28, 28]],
  3: [[11, 11], [20, 20], [29, 29]],
  4: [[12, 12], [28, 12], [12, 28], [28, 28]],
  5: [[11, 11], [29, 11], [20, 20], [11, 29], [29, 29]],
  6: [[12, 10], [28, 10], [12, 20], [28, 20], [12, 30], [28, 30]],
};

function DieChip({ die }: { die: ShownDie }) {
  const tone = die.read?.tone ?? 'plain';
  return (
    <span className="die-chip pop-in" data-tone={tone}>
      <svg viewBox="0 0 40 40" className="die-face" aria-hidden="true">
        <rect x="2" y="2" width="36" height="36" rx="8" fill="#fff6e0" stroke="#15100d" strokeWidth="3" />
        {(PIPS[die.face] ?? []).map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r="3.6" fill={die.face === 1 ? '#e5484d' : '#15100d'} />
        ))}
      </svg>
      {die.read && (
        <span>
          {die.read.word}
          {die.read.amount !== null && ` ${die.read.amount > 0 ? '+' : ''}${die.read.amount}`}
        </span>
      )}
    </span>
  );
}

export function Duel({ day, snap, ctl, onOver }: { day: DayState; snap: Snapshot; ctl: RunController; onOver: () => void }) {
  const layout = useLayout();
  const reduced = useReducedMotion();
  const [webgl] = useState(hasWebGL);
  const [quality, setQuality] = useState(pickQuality);
  // The stage's loader stays up until its first finished frame (BattleStage onReady): never a bare sky
  // or a graybox fighter swapping into the real one. The 2D duel has nothing to wait for.
  const [stageIn, setStageIn] = useState(!webgl);
  useEffect(() => {
    if (stageIn) return;
    const t = window.setTimeout(() => {
      console.warn('[duel] the stage took over', STAGE_WAIT_MS, 'ms to load; showing it as it is');
      setStageIn(true);
    }, STAGE_WAIT_MS);
    return () => window.clearTimeout(t);
  }, [stageIn]);
  const { run } = snap;
  const you = run.you;
  const rival = run.rival;
  const rivalName = fighterName(day.rival.fighter);
  const mine = pickedHand(run);
  const rivalHand = rivalHandOf(run);
  const fighters = useMemo(() => stageFighters(day.rival.fighter, `The ${rivalName}`), [day.rival.fighter, rivalName]);
  const arena = useMemo(() => arenaFor(day.date), [day.date]);

  const [lifted, setLifted] = useState<string | null>(null);
  const [showing, setShowing] = useState<Showing | null>(null);
  const [clear, setClear] = useState<StageWindow | undefined>(undefined);
  // Marks the clock has passed, read each frame: the reveal tucking aside, the letterbox, a title's end.
  const [marks, setMarks] = useState({ tucked: false, cinema: false, titleOn: false });
  const hud = useHud(showing?.playback ?? null);
  const hudRef = useRef(hud);
  useLayoutEffect(() => {
    hudRef.current = hud;
  });
  const turnOn = !!showing && !showing.intro;

  const rootRef = useRef<HTMLDivElement>(null);
  const midRef = useRef<HTMLDivElement>(null);
  const tilesRef = useRef<HTMLDivElement>(null);
  const skipped = useRef(false);

  // The stage window: the middle band, as fractions of the stage's height, so the camera's wide
  // shot fits both fighters between the HUD bands instead of behind them.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const mid = midRef.current;
    if (!root || !mid) return;
    const measure = () => {
      const r = root.getBoundingClientRect();
      const m = mid.getBoundingClientRect();
      if (r.height <= 0) return;
      const top = Math.round(((m.top - r.top) / r.height) * 1000) / 1000;
      const bottom = Math.round(((m.bottom - r.top) / r.height) * 1000) / 1000;
      setClear((c) => (c && c.top === top && c.bottom === bottom ? c : { top, bottom }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    ro.observe(mid);
    return () => ro.disconnect();
  }, [layout.mode]);


  // The page owns the frame loop: tick the clock, and read the marks the HUD changes on.
  useEffect(() => {
    if (!showing) return;
    const pb = showing.playback;
    let raf = 0;
    let frames = 0;
    let since = performance.now();
    const frame = () => {
      const t0 = performance.now();
      pb.tick(t0);
      // A device that cannot keep up draws the stage cheaper (smaller canvas, no bloom).
      frames++;
      if (t0 - since >= 1000) {
        if ((frames * 1000) / (t0 - since) < SLOW_FPS) setQuality((q) => (q === 'high' ? 'medium' : 'low'));
        frames = 0;
        since = t0;
      }
      const t = pb.time();
      const s = hudRef.current;
      const next = {
        tucked: s.revealAt !== null && t >= s.revealAt + REVEAL_HOLD_MS,
        cinema: !showing.intro && t < s.cinemaUntil,
        titleOn: !!s.title && t < s.title.until,
      };
      setMarks((m) => (m.tucked === next.tucked && m.cinema === next.cinema && m.titleOn === next.titleOn ? m : next));
      if (!pb.done()) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    // The clock only moves on frames (at most 100 ms each), so a device drawing a frame a second
    // would stretch a turn for ever. Past its budget and a grace, the turn lands as if skipped.
    const budget = Math.min(pb.plan.totalMs, showing.intro ? pb.plan.totalMs : TURN_BUDGET_MS);
    const watchdog = window.setTimeout(() => pb.skip(), budget + LATE_GRACE_MS);
    let live = true;
    const off = pb.onDone(() => {
      void showing.settled.then(() => {
        if (!live) return;
        const wait = !showing.intro && run.result && !skipped.current ? END_HOLD_MS : 0;
        window.setTimeout(() => {
          if (!live) return;
          setShowing((cur) => (cur === showing ? null : cur));
          setMarks({ tucked: false, cinema: false, titleOn: false });
        }, wait);
      });
    });
    return () => {
      live = false;
      cancelAnimationFrame(raf);
      window.clearTimeout(watchdog);
      off();
    };
  }, [showing, run.result]);

  // The duel is over once the last turn has played out and the server has the run.
  useEffect(() => {
    if (!showing && run.result) onOver();
  }, [showing, run.result, onOver]);

  // The intro before turn 1, once the stage chunk is in: the crane down and "Begin!". Input stays open.
  const fresh = run.turn === 1 && run.outcomes.length === 0;
  const onStageReady = useCallback(() => {
    setStageIn(true);
    if (fresh) setShowing((s) => s ?? { playback: createPlayback(planIntro({ reducedMotion: reduced }), now()), intro: true, settled: Promise.resolve(), before: {}, from: null, rivalFrom: null });
  }, [fresh, reduced]);

  if (!you || !rival) return null;

  const moves = MOVES.map((k) => moveFace(k, you));
  const hand = handFaces(mine, you);
  const all = [...moves, ...hand];
  const sel = all.find((f) => f.key === lifted) ?? null;
  const ready = (f: CardFace) => facePlayable(f, you);
  const canPlay = !turnOn && !snap.busy && !run.result && !!sel && ready(sel);

  function play() {
    if (!sel?.action || !canPlay || !you || !rival) return;
    const from = rootRef.current?.querySelector(`[data-face="${sel.key}"]`)?.getBoundingClientRect() ?? null;
    const r = ctl.play(sel.action);
    if (!r) return;
    skipped.current = false;
    setLifted(null);
    const rivalAct = r.played.outcome.events.find((e) => e.kind === 'played' && e.by === RIVAL);
    const rivalSlot = rivalAct?.kind === 'played' ? rivalAct.slot : undefined;
    const tiles = tilesRef.current;
    const rivalFrom = (rivalSlot !== undefined ? tiles?.querySelector(`[data-slot="${rivalSlot}"]`) : tiles)?.getBoundingClientRect() ?? null;
    setShowing({
      playback: turnPlayback(run, rivalHand, r.played.outcome, r.played.before, reduced, now()),
      intro: false,
      settled: r.settled,
      before: r.played.before,
      from,
      rivalFrom,
    });
  }

  function skip() {
    skipped.current = true;
    showing?.playback.skip();
  }

  const tap = (f: CardFace) => {
    if (turnOn) return;
    if (lifted === f.key && ready(f)) play();
    else setLifted(f.key);
  };
  const stateOf = (f: CardFace): CardState => (f.key === lifted ? 'lifted' : f.rest > 0 ? 'resting' : ready(f) ? 'ready' : 'disabled');

  const hpOf = (side: Side) => {
    const id = side === 'near' ? YOU : RIVAL;
    if (turnOn) return hud.hp[side] ?? showing.before[id] ?? 0;
    return (side === 'near' ? you.hp : rival.hp) ?? 0;
  };

  const faceOf = (side: Side, action: BattleAction): CardFace => {
    if (action.kind === 'card' && action.slot !== undefined) {
      const ids = side === 'near' ? mine : rivalHand;
      return cardFace(handCard(ids[action.slot]), action.slot);
    }
    return moveFace(action.kind as (typeof MOVES)[number]);
  };

  const turnNo = turnOn ? run.turn - 1 : run.turn;
  const caption = turnOn ? hud.caption : null;
  const title = hud.title && marks.titleOn ? hud.title : null;
  const wide = layout.mode === 'wide';

  return (
    <div ref={rootRef} className="screen duel" data-layout={layout.mode} data-cinema={marks.cinema ? '' : undefined} data-playing={turnOn ? '' : undefined}>
      {/* The stage, full bleed behind every band. */}
      <div className="duel-stage" data-stage={webgl ? '3d' : '2d'}>
        {webgl ? (
          <Suspense fallback={<div className="duel-sky" />}>
            <BattleStage
              onReady={onStageReady}
              arena={arena}
              fighters={fighters}
              playback={showing?.playback ?? null}
              pose={run.result ? { near: run.result.won ? 'victory' : 'defeat', far: run.result.won ? 'defeat' : 'victory' } : { near: turnOn ? 'idle' : 'ready', far: 'ready' }}
              quality={quality}
              reducedMotion={reduced}
              clear={clear}
              statuses={turnOn ? undefined : statusesFor(run)}
            />
          </Suspense>
        ) : (
          <div className="duel-sky" data-testid="stage-2d" />
        )}
        <div className="duel-loading" data-done={stageIn ? '' : undefined} role="status" aria-hidden={stageIn} aria-label="Setting the stage">
          <div className="duel-loading-ring" />
          <span className="duel-loading-text">Setting the stage</span>
        </div>
      </div>

      {/* The rival, and you, on top. */}
      <header className="duel-top" aria-label="Health">
        <div className="duel-bars">
          <div className="duel-side" data-side="you">
            <Portrait fighter={fighters.near.wanderer} size={wide ? 44 : 36} side="you" />
            <div className="duel-side-text">
              <span className="duel-who" style={{ color: '#8fbaff' }}>
                You
              </span>
              <HpBar hp={hpOf('near')} max={you.maxHp} label="Your health" />
            </div>
          </div>
          <div className="duel-turn" aria-label={`Turn ${turnNo}`}>
            <span className="duel-turn-word">Turn</span>
            <span className="duel-turn-num">{turnNo}</span>
            {snap.mode !== 'ranked' && (
              <span className="duel-turn-word" title={snap.mode === 'practice' ? 'Practice, not scored' : 'Guest, not saved'}>
                {snap.mode === 'practice' ? 'Practice' : 'Guest'}
              </span>
            )}
          </div>
          <div className="duel-side" data-side="rival">
            <div className="duel-side-text">
              <span className="duel-who" style={{ color: '#ff9a9c' }}>
                The {rivalName}
              </span>
              <HpBar hp={hpOf('far')} max={rival.maxHp} label="Rival health" />
            </div>
            <span key={`rh-${hud.hits.far}`} className={hud.hits.far > 0 ? 'shake' : undefined} style={{ display: 'inline-flex' }}>
              <Portrait fighter={day.rival.fighter} size={wide ? 44 : 36} />
            </span>
          </div>
        </div>
        <div ref={tilesRef} className="duel-tiles" aria-label="Rival's cards" role="group">
          <small className="duel-tiles-label" aria-hidden="true">
            Their cards
          </small>
          {handFaces(rivalHand, rival).map((f) => (
            <span key={f.key} data-slot={f.key} className="duel-tile">
              <Card face={f} size="tile" state={f.rest > 0 ? 'resting' : 'ready'} />
            </span>
          ))}
        </div>
      </header>

      {/* The stage window: the played cards, numbers, dice and titles live only in here. */}
      <div ref={midRef} className="duel-mid">
        {!webgl && (
          <div className="duel-2d" aria-hidden="true">
            <span key={`f-${hud.hits.far}`} className={`duel-2d-far${hud.hits.far > 0 ? ' shake' : ''}`}>
              <Portrait fighter={day.rival.fighter} size={wide ? 120 : 88} />
            </span>
            <span key={`n-${hud.hits.near}`} className={`duel-2d-near${hud.hits.near > 0 ? ' shake' : ''}`}>
              <Portrait fighter={fighters.near.wanderer} size={wide ? 120 : 88} side="you" />
            </span>
          </div>
        )}
        {turnOn && (
          <div className="reveals" data-tucked={marks.tucked ? '' : undefined}>
            <Reveal side="near" label="You" face={hud.revealed.near ? faceOf('near', hud.revealed.near) : null} from={showing.from} />
            <Reveal side="far" label={`The ${rivalName}`} face={hud.revealed.far ? faceOf('far', hud.revealed.far) : null} from={showing.rivalFrom} />
          </div>
        )}
        <Numbers list={hud.numbers} side="far" />
        <Numbers list={hud.numbers} side="near" />
        {turnOn && hud.dice.length > 0 && (
          <div className="dice-row" aria-live="polite">
            {hud.dice.slice(-2).map((d) => (
              <span key={d.id} className="dice-who" data-side={d.side}>
                <span className="dice-label">{d.side === 'near' ? 'You' : 'Them'}</span>
                <DieChip die={d} />
              </span>
            ))}
          </div>
        )}
        {title && (
          <div key={title.id} className="duel-title pop-in" data-tone={TITLE_TEXT[title.title].tone}>
            <span>{TITLE_TEXT[title.title].text}</span>
            {TITLE_TEXT[title.title].line && <small>{TITLE_TEXT[title.title].line}</small>}
          </div>
        )}
      </div>

      {/* The caption band: its own reserved strip, so a line never sits on a health bar or a button. */}
      <div className="duel-band" aria-live="polite">
        {caption ? (
          <p key={caption.id} className="duel-caption pop-in">
            {caption.text}
          </p>
        ) : !turnOn && !run.result ? (
          <p className="duel-caption duel-caption-hint">{run.turn === 1 ? 'Pick a move. They pick at the same time, then both flip.' : sel ? sel.preview : 'Your move.'}</p>
        ) : null}
      </div>

      {/* You: your cards, the four moves, and Play (Skip while a turn plays). */}
      <footer className="duel-bottom">
        <div className="duel-hand-row" inert={turnOn ? true : undefined}>
          <div role="group" aria-label="Your cards" className="duel-hand">
            {hand.map((f, i) => (
              <div key={f.key} className="duel-hand-slot" data-ability={i >= 4 ? '' : undefined}>
                <Choice face={f} state={stateOf(f)} onTap={() => tap(f)} />
              </div>
            ))}
          </div>
          <div role="group" aria-label="Moves" className="duel-moves">
            {moves.map((f) => (
              <MoveChip key={f.key} face={f} state={stateOf(f)} onTap={() => tap(f)} />
            ))}
          </div>
        </div>
        <div className="duel-act">
          <div className="duel-info">
            {turnOn ? (
              <span className="dim">Turn {turnNo} is playing out.</span>
            ) : sel ? (
              <span>
                <strong>{sel.name}</strong> <span className="dim">{sel.preview}</span>
              </span>
            ) : (
              <span className="dim">Tap a move or card to read it, then play it.</span>
            )}
          </div>
          {turnOn ? (
            <button type="button" className="btn btn-ghost duel-go" onClick={skip}>
              <FastForward className="btn-icon" aria-hidden="true" /> Skip
            </button>
          ) : (
            <button type="button" className={`btn duel-go ${canPlay ? 'btn-ready' : 'btn-wait'}`} disabled={!canPlay} onClick={play}>
              {canPlay ? (
                <>
                  <Play className="btn-icon" aria-hidden="true" /> Play
                </>
              ) : sel ? (
                'Not ready'
              ) : (
                'Pick a move'
              )}
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}

type RevealProps = { side: Side; label: string; face: CardFace | null; from: DOMRect | null };

/**
 * One played card in the middle: it flies in from where it was (your hand, their tile row), face
 * down until its reveal cue, then flips. Its full name sits under it on a plate.
 */
function Reveal({ side, label, face, from }: RevealProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const flew = useRef(false);
  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el || flew.current || !from || typeof el.animate !== 'function') return;
    flew.current = true;
    const to = el.getBoundingClientRect();
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    const s = Math.max(0.3, Math.min(1, from.width / Math.max(1, to.width)));
    el.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${s})`, opacity: 0.6 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.1)' });
  }, [from]);
  return (
    <div className="reveal cs-reveal" data-side={side}>
      <span className="reveal-tag" data-side={side}>
        {label}
      </span>
      <div ref={cardRef} className="reveal-card">
        {face ? <Card key={face.key} face={face} size="reveal" className="flip-in" /> : <CardBack />}
      </div>
      <span className="reveal-name">{face ? face.name : ' '}</span>
    </div>
  );
}
