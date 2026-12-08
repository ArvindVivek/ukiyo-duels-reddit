// The pair draft: six rounds of "keep one of two, the other goes to the other side". You choose in
// rounds 1, 3 and 5, the rival in 2, 4 and 6; rounds 1-4 are cards and 5-6 abilities. All six pairs
// show from the start in the round strip, so a player can plan; tap a round to look at its pair.
//
// The shared rules apply your pick and the rival's answer at once (run.ts pickCard), so this screen
// plays the rounds back one by one: `seen` counts the rounds already shown landing in the hands.
// Your round: the kept card flies to your hand, the other to theirs. Their round: a short beat while
// they choose, then "The Ronin keeps X, you get Y" as both cards fly.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, CircleHelp, Eye, Hourglass, Sparkles, Undo2 } from 'lucide-react';
import { HAND_CARD_SLOTS, HAND_SLOTS } from '../../shared/engine/types';
import { draftRows, YOUR_PICKS, type DraftRow } from '../../shared/daily/run';
import { fighterName } from '../../shared/daily/rival';
import { artDataUri, itemArtSvg } from '../../shared/itemArt';
import type { DayState } from '../../shared/api';
import type { CardId } from '../../shared/engine/types';
import { Card, EmptySlot } from '../card/Card';
import { kindOf, type CardFace } from '../card/cardModel';
import { effectExtras, kindWord, powerLine, slotFace, waitLine } from '../faces';
import { PHONE_MAX_WIDTH, useLayout } from '../layout';
import { Portrait } from '../ui';
import type { RunController, Snapshot } from '../useRun';
import { flyTo, type Flight } from './fly';
import { Header } from './Header';
import './draft.css';

/** The rival's beat before its choice shows (ms): long enough to read "is choosing". */
const THINK_MS = 900;
/** How long "The Ronin keeps X, you get Y" stays up after the cards land (ms). */
const HOLD_MS = 1100;
/** The pause after the sixth round lands before the versus screen (ms). */
const DONE_MS = 600;
/** A phone this short or shorter (px) stacks the two options and hides the hands: side by side at
 *  390x512 the bonus lines ran out of their panels. Matches the max-height query in draft.css. */
const SHORT_MAX_HEIGHT = 600;

type Stage = 'idle' | 'think' | 'fly';

/** Each side's hand, slot by slot, from the rounds already shown. */
function handsAt(rows: DraftRow[], seen: number): { you: (CardId | null)[]; rival: (CardId | null)[] } {
  const you: (CardId | null)[] = Array.from({ length: HAND_SLOTS }, () => null);
  const rival: (CardId | null)[] = Array.from({ length: HAND_SLOTS }, () => null);
  rows.slice(0, seen).forEach((r, slot) => {
    if (r.taken === null) return;
    const kept = r.pair[r.taken];
    const left = r.pair[1 - r.taken];
    if (r.chooser === 'you') {
      you[slot] = kept;
      rival[slot] = left;
    } else {
      rival[slot] = kept;
      you[slot] = left;
    }
  });
  return { you, rival };
}

const nameOf = (r: DraftRow, i: number) => slotFace(r.pair[i], r.round - 1).name;

export function Draft({ day, snap, ctl, onDone, onHelp }: { day: DayState; snap: Snapshot; ctl: RunController; onDone: () => void; onHelp: () => void }) {
  const { mode, width, height } = useLayout();
  // Too short or too narrow for two options side by side with their words: a phone under 600px tall
  // (320x480) or a compact window under 700px wide (552x512). The options stack, one per row.
  const stacked = (mode === 'phone' && height <= SHORT_MAX_HEIGHT) || (mode === 'compact' && width < PHONE_MAX_WIDTH);
  const rows = draftRows(snap.run);
  const rival = fighterName(day.rival.fighter);
  const [seen, setSeen] = useState(() => rows.filter((r) => r.taken !== null).length);
  const [stage, setStage] = useState<Stage>('idle');
  const [sel, setSel] = useState<{ round: number; i: number } | null>(null);
  const [peek, setPeek] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const row: DraftRow | undefined = rows[seen];
  const decided = row?.taken ?? null;
  const roundNo = row?.round ?? 0;
  const chooser = row?.chooser ?? 'you';

  // Play back a round that the rules have decided but the screen has not shown yet.
  useEffect(() => {
    if (!roundNo || decided === null) return;
    let live = true;
    const flights: Flight[] = [];
    const timers: number[] = [];
    const land = () => {
      if (!live) return;
      setStage('fly');
      const el = (q: string) => root.current?.querySelector(q) ?? null;
      const slot = roundNo - 1;
      const keeper = chooser;
      const other = keeper === 'you' ? 'rival' : 'you';
      // A short screen hides the hands (the round strip marks who kept what): the card lands on its
      // picture in the strip instead.
      const target = (who: string, k: number) => {
        const hand = el(`[data-slot="${who}-${slot}"]`);
        return hand && hand.getClientRects().length > 0 ? hand : el(`[data-art="${slot}-${k}"]`);
      };
      flights.push(flyTo(el(`[data-offer="${decided}"] .uc-card`), target(keeper, decided), { lift: keeper === 'you' ? -16 : -40 }));
      flights.push(flyTo(el(`[data-offer="${1 - decided}"] .uc-card`), target(other, 1 - decided), { delay: 140, lift: other === 'you' ? -16 : -40 }));
      void Promise.all(flights.map((f) => f.done)).then(() => {
        timers.push(
          window.setTimeout(
            () => {
              if (!live) return;
              setSeen(roundNo);
              setStage('idle');
            },
            chooser === 'rival' ? HOLD_MS : 60,
          ),
        );
      });
    };
    // Started from a timer, not the effect body, so the state changes never cascade a render.
    const begin = () => {
      if (!live) return;
      setPeek(null);
      if (chooser === 'rival') {
        setStage('think');
        timers.push(window.setTimeout(land, THINK_MS));
      } else {
        land();
      }
    };
    timers.push(window.setTimeout(begin, 0));
    return () => {
      live = false;
      timers.forEach((t) => window.clearTimeout(t));
      flights.forEach((f) => f.cancel());
    };
  }, [roundNo, chooser, decided]);

  useEffect(() => {
    if (seen < rows.length) return;
    const t = window.setTimeout(onDone, DONE_MS);
    return () => window.clearTimeout(t);
  }, [seen, rows.length, onDone]);

  const yourTurn = !!row && row.chooser === 'you' && row.taken === null && stage === 'idle';
  const selected = row && sel?.round === row.round ? sel.i : null;
  const keep = useCallback(
    (i: number) => {
      if (!yourTurn || snap.busy) return;
      setSel(null);
      void ctl.pick(i);
    },
    [yourTurn, snap.busy, ctl],
  );

  const hands = handsAt(rows, seen);
  const shown = peek !== null ? rows[peek] : row;
  const myPick = Math.min(YOUR_PICKS, rows.slice(0, seen + 1).filter((r) => r.chooser === 'you').length);

  // What the line under the title says, by what is happening.
  let title: string;
  let line: string;
  if (!row) {
    title = 'Both hands are set';
    line = `Next: the duel against the ${rival}.`;
  } else if (peek !== null && shown && shown.round !== row.round) {
    title = `Round ${shown.round} of 6`;
    line = shown.taken !== null ? 'Already played.' : shown.chooser === 'you' ? 'Coming up: you will choose here.' : `Coming up: the ${rival} will choose here, and you get the other.`;
  } else if (row.chooser === 'rival') {
    title = `Round ${row.round} of 6`;
    line = stage === 'fly' && decided !== null ? '' : `The ${rival} is choosing. You get the card they leave.`;
  } else {
    title = `Round ${row.round} of 6`;
    line = row.kind === 'ability' ? `Abilities are special moves; each plays once a fight. Keep one, the ${rival} gets the other.` : `Your pick ${myPick} of ${YOUR_PICKS}. Keep one, the ${rival} gets the other.`;
  }
  const beat = row && row.chooser === 'rival' && stage === 'fly' && decided !== null ? { kept: nameOf(row, decided), got: nameOf(row, 1 - decided) } : null;

  const help = (
    <button type="button" className="chip-btn dr-help" onClick={onHelp} aria-label="How to play" title="How to play">
      <CircleHelp aria-hidden="true" className="dr-help-icon" />
      {mode !== 'phone' && <span>How to play</span>}
    </button>
  );

  return (
    <div className="screen dr fade-in" data-layout={mode} data-stacked={stacked ? '' : undefined} ref={root}>
      <Header day={day} mode={snap.mode} action={help} />
      <div className="dr-body">
        <Rounds rows={rows} seen={seen} peek={peek} rival={day.rival.fighter} onPeek={(i) => setPeek(i === seen || stage !== 'idle' ? null : i)} />
        <div className="dr-board">
          <HandRow who="rival" fighter={day.rival.fighter} ids={hands.rival} thinking={stage === 'think'} small={mode === 'compact'} />
          <section className="dr-main panel" aria-label="This round">
            <div className="dr-head">
              <h1 className="display dr-title">{title}</h1>
              <span className="dr-kind" data-kind={shown?.kind ?? 'card'}>
                {shown?.kind === 'ability' ? <Sparkles aria-hidden="true" /> : null}
                {shown?.kind === 'ability' ? 'Abilities' : 'Cards'}
              </span>
            </div>
            <p className="dr-line" aria-live="polite">
              {beat ? (
                <span className="dr-beat">
                  The {rival} keeps <b>{beat.kept}</b>, you get <b>{beat.got}</b>
                </span>
              ) : (
                line
              )}
            </p>
            {shown && (
              <div className="dr-pair" role="group" aria-label="Cards on offer" data-peek={peek !== null ? '' : undefined}>
                {shown.pair.map((id, i) => {
                  const face = slotFace(id, shown.round - 1);
                  const isNow = shown === row;
                  const kept = isNow ? (stage !== 'idle' ? decided : null) : shown.taken;
                  const state = isNow && yourTurn ? (selected === i ? 'lifted' : 'ready') : kept === i ? 'lifted' : 'ready';
                  return (
                    <Option
                      key={`${shown.round}-${id}`}
                      face={face}
                      index={i}
                      state={state}
                      gone={isNow && stage === 'fly'}
                      mark={markFor(shown, i, kept, rival)}
                      foe={kept !== null && (shown.chooser === 'rival') === (kept === i)}
                      onTap={isNow && yourTurn && !snap.busy ? () => (selected === i ? keep(i) : setSel({ round: shown.round, i })) : undefined}
                    />
                  );
                })}
              </div>
            )}
            <div className="dr-cta">
              {peek !== null ? (
                <button type="button" className="btn btn-ghost btn-wide" onClick={() => setPeek(null)}>
                  <Undo2 className="btn-icon" aria-hidden="true" /> Back to round {row?.round ?? 6}
                </button>
              ) : yourTurn ? (
                <button type="button" className={`btn btn-wide ${selected !== null ? 'btn-ready' : 'btn-wait'}`} disabled={selected === null || snap.busy} onClick={() => selected !== null && keep(selected)}>
                  {selected !== null ? (
                    <>
                      <Check className="btn-icon" aria-hidden="true" /> Keep {slotFace(row.pair[selected], row.round - 1).name}
                    </>
                  ) : (
                    'Tap a card to choose'
                  )}
                </button>
              ) : (
                <div className="dr-wait" aria-hidden="true">
                  {row && row.chooser === 'rival' ? <Portrait fighter={day.rival.fighter} size={28} /> : <Eye />}
                  <span>{row ? (row.chooser === 'rival' ? `The ${rival}'s pick` : 'Into your hand') : 'To the duel'}</span>
                </div>
              )}
            </div>
          </section>
          <HandRow who="you" fighter={day.rival.fighter} ids={hands.you} thinking={false} small={mode === 'compact'} />
        </div>
      </div>
    </div>
  );
}

function markFor(r: DraftRow, i: number, kept: number | null, rival: string): string | null {
  if (kept === null) return null;
  if (r.chooser === 'you') return kept === i ? 'You keep' : `To the ${rival}`;
  return kept === i ? `The ${rival} keeps` : 'To you';
}

function Option({
  face,
  index,
  state,
  gone,
  mark,
  foe,
  onTap,
}: {
  face: CardFace;
  index: number;
  state: 'ready' | 'lifted';
  gone: boolean;
  mark: string | null;
  foe: boolean;
  onTap?: () => void;
}) {
  const power = powerLine(face);
  const extras = effectExtras(face);
  return (
    <div className="dr-opt" data-state={state} data-foe={foe ? '' : undefined} data-kind={kindOf(face.glyph)} onClick={onTap} data-tappable={onTap ? '' : undefined}>
      <div className="dr-opt-card" data-offer={index} data-gone={gone ? '' : undefined}>
        <Card face={face} size="draft" state={state} onTap={onTap ? () => undefined : undefined} />
      </div>
      <div className="dr-opt-info">
        {mark && <span className="dr-mark">{mark}</span>}
        <div className="dr-opt-name">{face.name}</div>
        <div className="dr-stats">
          {/* "6 damage", "Blocks 4", "Heals 5" already say the kind; an ability says it is one. */}
          {power ? (
            <span className="dr-stat dr-stat-strong" data-kind={kindOf(face.glyph)}>
              {power}
            </span>
          ) : (
            <span className="dr-stat" data-kind={kindOf(face.glyph)}>
              {kindWord(face)}
            </span>
          )}
          <span className="dr-stat">
            {power && <Hourglass aria-hidden="true" />} {waitLine(face)}
          </span>
        </div>
        {extras && <p className="dr-effect">{extras}</p>}
        {face.gildedText && <p className="dr-bonus">Bonus: {face.gildedText}</p>}
      </div>
    </div>
  );
}

/** The six rounds, open from the start: who chooses each, and what went where once played. */
function Rounds({ rows, seen, peek, rival, onPeek }: { rows: DraftRow[]; seen: number; peek: number | null; rival: string; onPeek: (i: number) => void }) {
  const name = fighterName(rival);
  return (
    <ol className="dr-rounds" aria-label="All six rounds">
      {rows.map((r, i) => {
        const played = i < seen;
        const now = i === seen;
        const label = `Round ${r.round}: ${r.chooser === 'you' ? 'you choose' : `the ${name} chooses`}, ${nameOf(r, 0)} or ${nameOf(r, 1)}${played && r.taken !== null ? `. ${r.chooser === 'you' ? 'You kept' : `The ${name} kept`} ${nameOf(r, r.taken)}` : ''}`;
        return (
          <li key={r.round}>
            <button
              type="button"
              className="dr-round"
              data-who={r.chooser}
              data-now={now ? '' : undefined}
              data-played={played ? '' : undefined}
              data-peek={peek === i ? '' : undefined}
              data-kind={r.kind}
              aria-label={label}
              aria-current={now ? 'step' : undefined}
              onClick={() => onPeek(i)}
            >
              <span className="dr-round-who">
                {r.chooser === 'you' ? <span className="dr-you-dot">You</span> : <Portrait fighter={rival} size={20} />}
                <span className="dr-round-num">{r.round}</span>
              </span>
              <span className="dr-round-pair">
                {r.pair.map((id, k) => (
                  <img
                    key={id}
                    src={artDataUri(itemArtSvg(id))}
                    alt=""
                    draggable={false}
                    className="dr-round-art"
                    data-art={`${i}-${k}`}
                    data-kind={kindOf(slotFace(id, i).glyph)}
                    data-kept={played && r.taken === k ? r.chooser : undefined}
                    data-left={played && r.taken !== null && r.taken !== k ? '' : undefined}
                  />
                ))}
              </span>
              <span className="dr-round-text">
                <span className="dr-round-title">
                  Round {r.round} · {r.chooser === 'you' ? 'You choose' : `${name} chooses`}
                </span>
                <span className="dr-round-names">
                  {played && r.taken !== null ? (
                    <>
                      {r.chooser === 'you' ? 'You kept' : 'They kept'} <b>{nameOf(r, r.taken)}</b>
                    </>
                  ) : (
                    <>
                      {nameOf(r, 0)} <span className="dim">or</span> {nameOf(r, 1)}
                    </>
                  )}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function HandRow({ who, fighter, ids, thinking, small }: { who: 'you' | 'rival'; fighter: string; ids: (CardId | null)[]; thinking: boolean; small: boolean }) {
  const name = fighterName(fighter);
  return (
    <div className="dr-hand" data-who={who} role="group" aria-label={who === 'you' ? 'Your hand' : 'Their hand'}>
      <span className="dr-hand-label" data-thinking={thinking ? '' : undefined}>
        {who === 'rival' ? <Portrait fighter={fighter} size={small ? 26 : 34} /> : <span className="dr-you-badge">You</span>}
        <span className="dr-hand-name">{who === 'you' ? 'Your hand' : `The ${name}`}</span>
      </span>
      <span className="dr-tiles">
        {ids.map((id, slot) => (
          <span key={slot} className="dr-tile" data-slot={`${who}-${slot}`}>
            {id ? <Card face={slotFace(id, slot)} size="tile" className="pop-in" /> : <EmptySlot ability={slot >= HAND_CARD_SLOTS} size="tile" />}
          </span>
        ))}
      </span>
    </div>
  );
}
