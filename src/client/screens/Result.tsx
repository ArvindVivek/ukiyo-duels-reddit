// The result card: the score ticking up with its parts in plain words, rank and streak, the day's
// top 10, sharing to the comments (with the exact line shown first), and a practice rematch.
import { useEffect, useState } from 'react';
import { Flame, LogIn, MessageSquare, RotateCcw, Trophy } from 'lucide-react';
import { showLoginPrompt } from '@devvit/web/client';
import type { BoardRow, DayState } from '../../shared/api';
import { fighterName } from '../../shared/daily/rival';
import { formatScore, scoreRun, type Score } from '../../shared/daily/score';
import { shareText } from '../../shared/daily/share';
import { api, FRIENDLY, isFail } from '../api';
import { Portrait } from '../ui';
import type { RunController, Snapshot } from '../useRun';
import { Header } from './Header';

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

  const preview = result && score ? shareText(day.rival, result, score.total, day.date) : null;

  async function share() {
    setSharing(true);
    const r = await api.share({ date: day.date });
    setSharing(false);
    if (isFail(r)) return notice(FRIENDLY[r.code]);
    setShared(true);
    notice('Shared to the comments.');
  }

  const rival = fighterName(day.rival.fighter);

  return (
    <div className="screen fade-in">
      <Header day={day} mode={mode} streak={finish?.streak} />
      <div className="center" style={{ gap: 4 }}>
        <Portrait fighter={day.rival.fighter} size={64} />
        <h1 className="display pop-in" style={{ fontSize: 38, margin: 0, color: won ? 'var(--hud-gold)' : 'var(--hud-text)' }}>
          {won ? 'Victory!' : 'Defeated'}
        </h1>
        <span className="dim" style={{ fontSize: 15 }}>
          {won ? `You beat the ${rival}` : `The ${rival} won this one`}
          {result ? ` in ${result.turns} turn${result.turns === 1 ? '' : 's'}` : ''}
        </span>
      </div>

      <div className="center" style={{ gap: 6 }}>
        <div className="display" style={{ fontSize: 52 }} aria-label={`Score ${score?.total ?? 0}`}>
          {formatScore(shown)}
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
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

      <div style={{ display: 'flex', gap: 6, justifyContent: 'center' }} role="tablist">
        {(['score', 'board'] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className="chip-btn" style={tab === t ? { background: 'var(--hud-gold)', color: 'var(--ink-line)', borderColor: 'var(--hud-gold)' } : undefined} onClick={() => setTab(t)}>
            {t === 'score' ? 'How you scored' : "Today's top 10"}
          </button>
        ))}
      </div>

      {/* Sized to its content (scrolling when the screen is short); the spacer below takes the rest. */}
      <div data-scrolls className="panel" style={{ flex: '0 1 auto', minHeight: 0, padding: '8px 12px', overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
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
      <div className="grow" />

      {ranked && finish && preview && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <button type="button" className="btn btn-gold btn-wide" disabled={shared || sharing} onClick={() => void share()}>
            <MessageSquare className="btn-icon" aria-hidden="true" /> {shared ? 'Shared to comments' : 'Share to comments'}
          </button>
          {!shared && (
            <span className="hint" style={{ fontSize: 13 }}>
              Posts as you: "{preview}"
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
  );
}

function ScoreParts({ score }: { score: Score | null }) {
  if (!score) return <span className="dim">No score for this run.</span>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {score.parts.map((p) => (
        <div key={p.label} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 16 }}>
          <span>{p.label}</span>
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
              {r.won ? `won in ${r.turns}` : 'lost'}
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
