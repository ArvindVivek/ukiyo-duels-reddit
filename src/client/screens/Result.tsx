// The result card: the score ticking up with its parts in plain words, rank and streak, the day's
// top 10, sharing to the comments (with the exact line shown first), and a practice rematch.
import { useEffect, useState } from 'react';
import { Flame, LogIn, MessageSquare, RotateCcw, Trophy } from 'lucide-react';
import { showLoginPrompt } from '@devvit/web/client';
import type { BoardRow, DayState } from '../../shared/api';
import { fighterName } from '../../shared/daily/rival';
import { formatScore, scoreRun, type Score } from '../../shared/daily/score';
import { shareText } from '../../shared/daily/share';
import { SCORE } from '../../shared/daily/tuning';
import { api, FRIENDLY, isFail } from '../api';
import { useLayout } from '../layout';
import { Portrait } from '../ui';
import type { RunController, Snapshot } from '../useRun';
import { Header } from './Header';
import './screens.css';

/** "11 damage dealt × 10" reads as "11 damage dealt, 10 points each": no bare multiplier. */
function plainPart(label: string): string {
  return label.replace(/ × (\d+)$/, (_m, n: string) => `, ${n} points each`);
}

/** Counts up to the score so a gain is seen, not swapped in. */
function useTicker(target: number, ms = 900): number {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      setShown(Math.round(target * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return shown;
}

export function Result({
  day,
  snap,
  ctl,
  notice,
  onPractice,
}: {
  day: DayState;
  snap: Snapshot;
  ctl: RunController;
  notice: (t: string) => void;
  onPractice: () => void;
}) {
  const { run, mode, finish } = snap;
  const layout = useLayout().mode;
  const ranked = mode === 'ranked';
  const result = run.result;
  const score: Score | null = ranked && finish ? finish.score : result ? scoreRun(result) : null;
  const won = result?.won ?? (score ? score.parts[0]?.label === 'Win' : false);
  const shown = useTicker(score?.total ?? 0);
  const [tab, setTab] = useState<'score' | 'board'>('score');
  const [board, setBoard] = useState<{ rows: BoardRow[]; players: number } | null>(ranked ? null : { rows: day.board, players: day.players });
  const [shared, setShared] = useState(finish?.shared ?? false);
  const [sharing, setSharing] = useState(false);

  // A ranked finish changes the board: fetch it fresh (the loading state is a spinner in its place).
  useEffect(() => {
    if (!ranked) return;
    let live = true;
    void api.state().then((s) => {
      if (!live) return;
      setBoard(isFail(s) ? { rows: day.board, players: day.players } : { rows: s.board, players: s.players });
    });
    return () => {
      live = false;
    };
  }, [ranked, day]);

  const preview = result && score && day.me.username ? shareText(day.rival, result, score.total, day.date, day.me.username) : null;
  // Read once on mount: the hours until the next daily post, for the "come back" line.
  const [hoursLeft] = useState(() => {
    const now = new Date();
    const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
    return Math.max(1, Math.ceil((midnight - now.getTime()) / 3_600_000));
  });

  async function share() {
    setSharing(true);
    const r = await api.share({ date: day.date });
    setSharing(false);
    if (isFail(r)) return notice(FRIENDLY[r.code]);
    setShared(true);
    notice('Shared to the comments.');
  }

  const rival = fighterName(day.rival.fighter);
  const next = nextStep({ won, rival, rivalHp: run.rival?.hp ?? null, rivalMax: run.rival?.maxHp ?? null, isToday: day.isToday, streak: ranked ? (finish?.streak ?? 0) : 0, hoursLeft });

  return (
    <div className="screen rs fade-in" data-layout={layout}>
      <Header day={day} mode={mode} streak={finish?.streak} />
      {/* The one result card: it takes the free height and spreads its sections through it. On a
          wide screen the verdict and score sit left, the breakdown and board right. */}
      <div className="panel rs-card">
      <div className="rs-top">
        <Portrait fighter={day.rival.fighter} size={layout === 'wide' ? 96 : 64} />
        <h1 className="display pop-in rs-verdict" style={{ color: won ? 'var(--hud-gold)' : 'var(--hud-text)' }}>
          {won ? 'Victory!' : 'Defeated'}
        </h1>
        <span className="dim" style={{ fontSize: 15 }}>
          {won ? `You beat the ${rival}` : `The ${rival} won this one`}
          {result ? ` in ${result.turns} turn${result.turns === 1 ? '' : 's'}` : ''}
        </span>
      </div>

      <div className="rs-score">
        <div className="display rs-total" aria-label={`Score ${score?.total ?? 0}`}>
          {formatScore(shown)}
        </div>
        <div className="rs-chips">
          {ranked && finish && (
            <span className="chip">
              <Trophy aria-hidden="true" color="#f7b93e" /> #{finish.rank} of {finish.of}
            </span>
          )}
          {ranked && finish && finish.streak > 0 && (
            <span className="chip">
              <Flame aria-hidden="true" color="#f7b93e" /> {finish.streak}-day streak
            </span>
          )}
          {!ranked && <span className="chip">{mode === 'practice' ? 'Practice, not scored' : 'Not saved'}</span>}
        </div>
      </div>

      <div className="rs-detail">
      <div className="rs-tabs" role="tablist">
        {(['score', 'board'] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className="chip-btn" style={tab === t ? { background: 'var(--hud-gold)', color: 'var(--ink-line)', borderColor: 'var(--hud-gold)' } : undefined} onClick={() => setTab(t)}>
            {t === 'score' ? 'How you scored' : "Today's top 10"}
          </button>
        ))}
      </div>

      {/* Sized to its content, scrolling inside when the screen is short. */}
      <div data-scrolls className="rs-box">
        {tab === 'score' ? (
          <ScoreParts score={score} />
        ) : board ? (
          <Board rows={board.rows} players={board.players} />
        ) : (
          <div className="center" style={{ minHeight: 120 }}>
            <div className="spinner" aria-label="Loading the board" />
          </div>
        )}
      </div>
      </div>

      <p className="gold rs-next">{next}</p>
      </div>

      <div className="rs-actions">
      {ranked && finish && preview && (
        <div className="rs-share">
          <button type="button" className="btn btn-gold btn-wide" disabled={shared || sharing} onClick={() => void share()}>
            <MessageSquare className="btn-icon" aria-hidden="true" /> {shared ? 'Shared to comments' : 'Share to comments'}
          </button>
          {!shared && (
            <span className="hint" style={{ fontSize: 13 }}>
              Posts your result as a comment: "{preview}"
            </span>
          )}
        </div>
      )}
      {mode === 'guest' && (
        <button type="button" className="btn btn-gold btn-wide" onClick={() => showLoginPrompt()}>
          <LogIn className="btn-icon" aria-hidden="true" /> Log in to save your score
        </button>
      )}
      <button
        type="button"
        className="btn btn-ghost btn-wide"
        onClick={() => {
          ctl.practice();
          onPractice();
        }}
      >
        <RotateCcw className="btn-icon" aria-hidden="true" /> Practice rematch (not scored)
      </button>
      </div>
    </div>
  );
}

/** One specific, encouraging next step under the score. */
function nextStep(o: { won: boolean; rival: string; rivalHp: number | null; rivalMax: number | null; isToday: boolean; streak: number; hoursLeft: number }): string {
  const when = o.isToday ? `A new rival arrives at midnight UTC, in about ${o.hoursLeft} hour${o.hoursLeft === 1 ? '' : 's'}.` : "Today's duel is in the newest post.";
  if (o.won) return o.streak > 1 ? `${when} Come back to make it ${o.streak + 1} days in a row.` : when;
  // "Only N left" is encouraging only when it was close: a third of its health or less.
  const close = o.rivalHp !== null && o.rivalMax !== null && o.rivalHp > 0 && o.rivalHp * 3 <= o.rivalMax ? `The ${o.rival} had only ${o.rivalHp} health left. ` : '';
  return `${close}Try a practice rematch to learn its hand. ${when}`;
}

function ScoreParts({ score }: { score: Score | null }) {
  if (!score) return <span className="dim">No score for this run.</span>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {score.parts.map((p) => (
        <div key={p.label} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 16 }}>
          <span>{plainPart(p.label)}</span>
          <strong>+{formatScore(p.points)}</strong>
        </div>
      ))}
      <div style={{ borderTop: '1px solid var(--hud-line)', paddingTop: 6, display: 'flex', justifyContent: 'space-between', fontSize: 17 }}>
        <span className="gold">Total</span>
        <strong className="gold">{formatScore(score.total)}</strong>
      </div>
      <span className="hint" style={{ textAlign: 'left', fontSize: 13 }}>
        A win scores more with more health left and fewer turns used. A loss scores the damage you dealt.
      </span>
    </div>
  );
}

function Board({ rows, players }: { rows: BoardRow[]; players: number }) {
  if (!rows.length) return <span className="dim">No finished duels yet today. You could be first.</span>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, overflow: 'hidden' }}>
      {rows.map((r) => (
        <div
          key={`${r.rank}-${r.name}`}
          style={{
            display: 'grid',
            gridTemplateColumns: '34px 1fr auto',
            alignItems: 'center',
            fontSize: 15,
            padding: '2px 6px',
            borderRadius: 8,
            background: r.me ? 'rgb(247 185 62 / 0.16)' : undefined,
          }}
        >
          <span className="dim">#{r.rank}</span>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            u/{r.name}
            <span className="dim" style={{ fontSize: 13 }}>
              {' '}
              {r.won ? `won in ${r.turns} turn${r.turns === 1 ? '' : 's'}` : `lost, dealt ${Math.round(r.score / SCORE.perDamageOnLoss)}`}
            </span>
          </span>
          <strong>{formatScore(r.score)}</strong>
        </div>
      ))}
      <span className="dim" style={{ fontSize: 13, marginTop: 2 }}>
        {players} {players === 1 ? 'player' : 'players'} today
      </span>
    </div>
  );
}
