// The duel. The 3D stage fills the screen behind a HUD in four bands that never overlap (laid out
// in docs/UI-REDESIGN.md): health on top (you left, the rival right, the turn between) with the
// rival's six cards hanging under their bar; the stage window in the middle (the played cards,
// floating numbers and big titles); the action bar (what is picked or what just happened, and the
// one main button: Play, or Skip while a turn plays); and your hand at the bottom (four cards, two
// abilities, the four moves). Each turn is the stage director's cue plan on one clock
// (stage/clock.ts): the 3D fighters and this HUD both read it, so a number pops as the blow lands.
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { FastForward, Hourglass, Play } from 'lucide-react';
import type { DayState } from '../../shared/api';
import { fighterName } from '../../shared/daily/rival';
import { pickedHand, RIVAL, rivalHand as rivalHandOf, YOU } from '../../shared/daily/run';
import { MAX_TURNS, type BattleAction } from '../../shared/engine/turns';
import { Card, CardBack } from '../card/Card';
import { cardFace, facePlayable, kindOf, luckyLine, MOVES, moveFace, type CardFace, type CardState } from '../card/cardModel';
import { Glyph } from '../card/Glyph';
import { effectExtras, handCard, handFaces, powerLine, waitLine } from '../faces';
import { uiScale, useLayout } from '../layout';
import { HpBar, Portrait } from '../ui';
import type { RunController, Snapshot } from '../useRun';
import { createPlayback } from '../stage/clock';
import type { Playback, Quality, Side, StageWindow } from '../stage/contracts';
import { planIntro } from '../stage/director';
import { arenaFor, LATE_GRACE_MS, stageFighters, statusesFor, turnPlayback } from '../stage/duelShow';
import { TIMELINE_MS } from '../../shared/engine/timeline';
import { createHudStore, EMPTY_PLAY, NUMBER_MS, REVEAL_HOLD_MS, TITLE_TEXT, type HudPlay, type ShownDie, type ShownNumber } from '../stage/hudPlay';
import { hasWebGL } from '../stage/webgl';

const BattleStage = lazy(() => import('../stage/BattleStage'));

/** The longest the loader waits for the stage: a slow connection still gets its duel, models arriving late. */
const STAGE_WAIT_MS = 10000;

/** The clock's real time, read only in handlers and callbacks. */
const now = () => performance.now();

/**
 * The shake a hit gives a portrait. Each hit swaps between two same-looking animations (index.css),
 * which restarts the shake without remounting the portrait: a remount would blink its picture back
 * to the placeholder on every hit.
 */
const shakeClass = (hits: number) => (hits > 0 ? (hits % 2 === 1 ? 'shake' : 'shake shake-again') : undefined);

/** How long the knockout's last frame holds before the result screen, unless skipped. */
const END_HOLD_MS = 900;
/** Below this frame rate the stage steps its quality down a notch (checked once a second). */
const SLOW_FPS = 20;
/**
 * A die's chip shows once the 3D die has landed on its face (the tumble), never at the throw: the
 * stage shows the roll, the chip then reads the face out beside its thrower for as long as the die
 * holds it up (the face hold), and is gone before the wind-up, so it never sits over a hit's number.
 */
const DIE_LANDS_MS = TIMELINE_MS.tumble;
const DIE_READ_MS = TIMELINE_MS.faceHold;
const NO_MARKS = { gone: false, cinema: false, titleOn: false, landed: '' };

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

/** One of the four always-there moves: a button in its kind's color, its number big beside its name. */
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
      <Glyph kind={face.glyph} className="move-chip-glyph" />
      <span className="move-chip-name">{face.spent ? 'Used' : face.name}</span>
      {face.value !== null && <span className="move-chip-num">{face.value}</span>}
    </button>
  );
}

/** Where a card stands right now, in a few words: the chip beside its power in the read-out. */
function standing(face: CardFace, move: boolean): { text: string; tone: 'ok' | 'wait' | 'off' } {
  if (face.spent) return { text: 'Used', tone: 'off' };
  if (face.passive) return { text: 'Always on', tone: 'ok' };
  if (face.frozen) return { text: 'Frozen this turn', tone: 'wait' };
  if (face.rest > 0) return { text: `Ready in ${face.rest} turn${face.rest === 1 ? '' : 's'}`, tone: 'wait' };
  if (move && face.value !== null) return { text: 'Always ready', tone: 'ok' };
  if (face.value !== null && face.restTotal > 0) return { text: `Then ${waitLine(face).toLowerCase()}`, tone: 'ok' };
  return { text: waitLine(face), tone: 'ok' };
}

/**
 * The read-out of one card or move in the action bar: its name, its number and its wait as chips,
 * then what else it does. `live` is the card as it stands now (resting, used); `fresh` is the same
 * card untouched, so a resting card still says what it does. A rival's card reads in the same rows
 * as yours, so the bar keeps its height: its name takes the rival's color, the action button says
 * "Their card", and `theirs` names the owner for a screen reader.
 */
function ReadOut({ live, fresh, move, theirs }: { live: CardFace; fresh: CardFace; move: boolean; theirs: string | null }) {
  const power = powerLine(live);
  const stand = standing(live, move);
  const detail = live.key === 'gamble' ? `${luckyLine().replace(/^Once a fight\. /, '')}.` : move ? null : effectExtras(fresh);
  return (
    <div className="duel-caption duel-read" data-theirs={theirs ? '' : undefined}>
      <div className="duel-read-head">
        {theirs && <span className="sr-only">{theirs}: </span>}
        <strong className="duel-read-name">{live.name}</strong>
        {power && (
          <span className="duel-read-chip" data-kind={kindOf(live.glyph)}>
            {power}
          </span>
        )}
        <span className="duel-read-chip" data-tone={stand.tone}>
          {stand.tone === 'wait' && <Hourglass aria-hidden="true" />}
          {stand.text}
        </span>
      </div>
      {detail && <p className="duel-read-detail">{detail}</p>}
      {!move && fresh.gildedText && <p className="duel-read-detail duel-read-bonus">Bonus: {fresh.gildedText}</p>}
    </div>
  );
}

/** A second number in the same lane steps this far clear of the first, so two never sit on each other. */
const NUMBER_STEP_PX = 50;

function FloatNum({ n, dy }: { n: ShownNumber; dy: number }) {
  const dx = ((n.id * 37) % 70) - 35;
  const text = n.tone === 'heal' ? `+${n.value}` : n.tone === 'block' ? `${n.value}` : `-${n.value}`;
  return (
    <span className="dn" data-tone={n.tone} style={{ left: `calc(50% + ${dx}px)`, top: `${dy}px`, '--dn-ms': `${NUMBER_MS}ms` } as CSSProperties}>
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
      {/* The rival's lane stacks down toward the middle, yours up toward it: neither runs off the stage. */}
      {live.map((n, i) => (
        <FloatNum key={n.id} n={n} dy={(side === 'far' ? 1 : -1) * i * NUMBER_STEP_PX} />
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
    <span className="die-chip" data-tone={tone}>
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
  // One of the rival's cards being read (a tap on its tile). Reading one puts your own pick down.
  const [peek, setPeek] = useState<string | null>(null);
  const [showing, setShowing] = useState<Showing | null>(null);
  const [clear, setClear] = useState<StageWindow | undefined>(undefined);
  // Marks the clock has passed, read each frame: the played cards leaving, the letterbox, a title's
  // end, and which dice have landed (their ids, joined).
  const [marks, setMarks] = useState(NO_MARKS);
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
  // The knockout's last-frame hold, while it runs: Skip ends it at once.
  const endHold = useRef<(() => void) | null>(null);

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
        gone: s.revealAt !== null && t >= s.revealAt + REVEAL_HOLD_MS,
        cinema: !showing.intro && t < s.cinemaUntil,
        titleOn: !!s.title && t < s.title.until,
        landed: s.dice
          .filter((d) => t >= d.at + DIE_LANDS_MS && t < d.at + DIE_LANDS_MS + DIE_READ_MS)
          .map((d) => d.id)
          .join(','),
      };
      setMarks((m) => (m.gone === next.gone && m.cinema === next.cinema && m.titleOn === next.titleOn && m.landed === next.landed ? m : next));
      if (!pb.done()) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    // The clock only moves on frames (at most 100 ms each), so a device drawing a frame a second
    // would stretch a turn for ever. Past its planned length and a grace, the turn lands as if skipped.
    const watchdog = window.setTimeout(() => pb.skip(), pb.plan.totalMs + LATE_GRACE_MS);
    let live = true;
    let hold = 0;
    const off = pb.onDone(() => {
      void showing.settled.then(() => {
        if (!live) return;
        const last = !showing.intro && !!run.result;
        const land = () => {
          window.clearTimeout(hold);
          endHold.current = null;
          if (!live) return;
          // The last turn stays up (its caption, the hands dimmed) until the result takes over.
          // Clearing it first put "Pick a move" back for a frame in a duel that was already over.
          if (last) return onOver();
          setShowing((cur) => (cur === showing ? null : cur));
          setMarks(NO_MARKS);
        };
        if (!last || skipped.current) return land();
        endHold.current = land;
        hold = window.setTimeout(land, END_HOLD_MS);
      });
    });
    return () => {
      live = false;
      cancelAnimationFrame(raf);
      window.clearTimeout(watchdog);
      window.clearTimeout(hold);
      endHold.current = null;
      off();
    };
  }, [showing, run.result, onOver]);

  // A duel opened already finished (nothing left to play out) goes straight to its result.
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
  const theirs = handFaces(rivalHand, rival);
  const all = [...moves, ...hand];
  const sel = all.find((f) => f.key === lifted) ?? null;
  const peeked = theirs.find((f) => f.key === peek) ?? null;
  const ready = (f: CardFace) => facePlayable(f, you);
  const canPlay = !turnOn && !snap.busy && !run.result && !!sel && ready(sel);

  function play() {
    if (!sel?.action || !canPlay || !you || !rival) return;
    const from = rootRef.current?.querySelector(`[data-face="${sel.key}"]`)?.getBoundingClientRect() ?? null;
    const r = ctl.play(sel.action);
    if (!r) return;
    skipped.current = false;
    setLifted(null);
    setPeek(null);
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
    // On the knockout's last frame the turn is already done: Skip goes straight to the result.
    if (endHold.current) return endHold.current();
    showing?.playback.skip();
  }

  const tap = (f: CardFace) => {
    if (turnOn) return;
    setPeek(null);
    if (lifted === f.key && ready(f)) play();
    else setLifted(f.key);
  };
  const tapTheirs = (f: CardFace) => {
    if (turnOn) return;
    setLifted(null);
    setPeek((p) => (p === f.key ? null : f.key));
  };
  const stateOf = (f: CardFace): CardState => (f.key === lifted ? 'lifted' : f.rest > 0 ? 'resting' : ready(f) ? 'ready' : 'disabled');
  /** The same card untouched (no rest, not used), so a resting card's read-out still says what it does. */
  const freshOf = (f: CardFace, ids: typeof mine): CardFace => handFaces(ids).find((x) => x.key === f.key) ?? f;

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
  const landed = new Set(marks.landed ? marks.landed.split(',').map(Number) : []);
  const roomy = layout.mode !== 'phone';
  const portrait = roomy ? 48 : 40;
  const guest = snap.mode === 'practice' ? 'Practice' : snap.mode === 'guest' ? 'Guest' : null;

  return (
    <div ref={rootRef} className="screen duel" style={{ '--ui': uiScale(layout.width, layout.height) } as CSSProperties} data-layout={layout.mode} data-cinema={marks.cinema ? '' : undefined} data-playing={turnOn ? '' : undefined} data-turn-ms={turnOn ? showing.playback.plan.totalMs : undefined}>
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

      {/* Health: you on the left, the rival on the right, the turn between. The rival's cards hang
          under the rival's bar, apart from your hand at the bottom. */}
      <header className="duel-top">
        <div className="duel-bars" role="group" aria-label="Health">
          <div className="duel-side" data-side="you">
            <span className={shakeClass(hud.hits.near)} style={{ display: 'inline-flex' }}>
              <Portrait fighter={fighters.near.wanderer} size={portrait} side="you" />
            </span>
            <div className="duel-side-text">
              <span className="duel-who">You</span>
              <HpBar hp={hpOf('near')} max={you.maxHp} label="Your health" side="you" />
            </div>
          </div>
          <div className="duel-turn" aria-label={`Turn ${turnNo} of ${MAX_TURNS}${guest ? `. ${guest === 'Practice' ? 'Practice, not scored' : 'Guest, not saved'}` : ''}`}>
            <span className="duel-turn-word">Turn</span>
            <span className="duel-turn-num">
              {turnNo}
              <small>/{MAX_TURNS}</small>
            </span>
            {guest && <span className="duel-turn-word duel-turn-mode">{guest}</span>}
          </div>
          <div className="duel-side" data-side="rival">
            <div className="duel-side-text">
              <span className="duel-who">The {rivalName}</span>
              <HpBar hp={hpOf('far')} max={rival.maxHp} label="Rival health" side="rival" />
            </div>
            <span className={shakeClass(hud.hits.far)} style={{ display: 'inline-flex' }}>
              <Portrait fighter={day.rival.fighter} size={portrait} />
            </span>
          </div>
        </div>
        <div className="duel-theirs">
          <div ref={tilesRef} className="duel-tiles" aria-label="Rival's cards" role="group" inert={turnOn ? true : undefined}>
            <small className="duel-tiles-label" aria-hidden="true">
              Their cards
            </small>
            {theirs.map((f, i) => (
              <span key={f.key} data-slot={f.key} className="duel-tile" data-ability={i >= 4 ? '' : undefined} data-on={peek === f.key ? '' : undefined}>
                <Card face={f} size="tile" state={f.rest > 0 ? 'resting' : 'ready'} onTap={() => tapTheirs(f)} />
              </span>
            ))}
          </div>
        </div>
      </header>

      {/* The stage window: the played cards, numbers, dice and titles live only in here. */}
      <div ref={midRef} className="duel-mid">
        {!webgl && (
          <div className="duel-2d" aria-hidden="true">
            <span className={`duel-2d-far ${shakeClass(hud.hits.far) ?? ''}`}>
              <Portrait fighter={day.rival.fighter} size={roomy ? 120 : 88} />
            </span>
            <span className={`duel-2d-near ${shakeClass(hud.hits.near) ?? ''}`}>
              <Portrait fighter={fighters.near.wanderer} size={roomy ? 120 : 88} side="you" />
            </span>
          </div>
        )}
        {turnOn && (
          <div className="reveals" data-gone={marks.gone ? '' : undefined}>
            <Reveal side="near" label="You" face={hud.revealed.near ? faceOf('near', hud.revealed.near) : null} from={showing.from} />
            <Reveal side="far" label={`The ${rivalName}`} face={hud.revealed.far ? faceOf('far', hud.revealed.far) : null} from={showing.rivalFrom} />
          </div>
        )}
        <Numbers list={hud.numbers} side="far" />
        <Numbers list={hud.numbers} side="near" />
        {/* Each roll in its thrower's corner, away from both fighters: theirs top right, yours
            bottom left. The latest landed die per side, once the 3D die has shown its face. */}
        {turnOn &&
          (['far', 'near'] as const).map((side) => {
            const d = hud.dice.filter((x) => x.side === side && landed.has(x.id)).at(-1);
            return d ? (
              <span key={d.id} className="dice-who" data-side={side} aria-live="polite">
                <span className="dice-label">{side === 'near' ? 'You' : 'Them'}</span>
                <DieChip die={d} />
              </span>
            ) : null;
          })}
        {title && (
          <div key={title.id} className="duel-title pop-in" data-tone={TITLE_TEXT[title.title].tone}>
            <span>{TITLE_TEXT[title.title].text}</span>
            {TITLE_TEXT[title.title].line && <small>{TITLE_TEXT[title.title].line}</small>}
          </div>
        )}
      </div>

      {/* The action bar: its own reserved strip above your hand. On the left, what is picked or what
          just happened; on the right, the one main button, always in the same place. */}
      <div className="duel-band">
        <div className="duel-plate" data-mode={turnOn ? 'turn' : sel ? 'read' : peeked ? 'theirs' : 'idle'}>
          <div className="duel-plate-text" aria-live="polite">
            {caption ? (
              <p key={caption.id} className="duel-caption duel-say pop-in">
                {caption.text}
              </p>
            ) : turnOn ? (
              <p className="duel-caption duel-caption-hint">Turn {turnNo} is playing out.</p>
            ) : run.result ? null : sel ? (
              <ReadOut live={sel} fresh={freshOf(sel, mine)} move={sel.level === null} theirs={null} />
            ) : peeked ? (
              <ReadOut live={peeked} fresh={freshOf(peeked, rivalHand)} move={false} theirs={`The ${rivalName}'s card`} />
            ) : (
              <div className="duel-caption duel-idle">
                <strong className="duel-idle-title">Your turn</strong>
                <p className="duel-caption-hint">
                  {run.turn === 1 ? `Tap a card or a move to read it, then press Play. The ${rivalName} picks at the same time.` : 'Tap a card or a move to read it, then press Play.'}
                </p>
              </div>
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
                sel.spent ? 'Used' : sel.passive ? 'Plays itself' : 'Not ready'
              ) : peeked ? (
                'Their card'
              ) : (
                'Pick a move'
              )}
            </button>
          )}
        </div>
      </div>

      {/* Your hand: four cards, two abilities, and the four moves that are always there. */}
      <footer className="duel-bottom">
        <div className="duel-hand-row" inert={turnOn ? true : undefined}>
          <div role="group" aria-label="Your cards" className="duel-hand">
            <div className="duel-cards">
              {hand.slice(0, 4).map((f) => (
                <span key={f.key} className="duel-hand-slot" data-face={f.key}>
                  <Card face={f} size="hand" state={stateOf(f)} onTap={() => tap(f)} />
                </span>
              ))}
            </div>
            <div className="duel-abilities">
              {hand.slice(4).map((f) => (
                <span key={f.key} className="duel-hand-slot" data-face={f.key}>
                  <Card face={f} size="hand" state={stateOf(f)} onTap={() => tap(f)} />
                </span>
              ))}
            </div>
          </div>
          <div role="group" aria-label="Moves" className="duel-moves">
            {moves.map((f) => (
              <MoveChip key={f.key} face={f} state={stateOf(f)} onTap={() => tap(f)} />
            ))}
          </div>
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
        {/* Theirs turns a breath after yours, so the eye reads one, then the other. */}
        {face ? <Card key={face.key} face={face} size="reveal" className={side === 'far' ? 'flip-in-late' : 'flip-in'} /> : <CardBack />}
      </div>
      <span className="reveal-name">{face ? face.name : ' '}</span>
    </div>
  );
}
