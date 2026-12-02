// The inline post: the day, today's rival and whose hand it plays, and one button into the game.
// Tap only, no scrolling. A player who has already played sees their score and rank instead.
import './index.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { requestExpandedMode } from '@devvit/web/client';
import { Flame, Play, RotateCcw, Trophy, Users } from 'lucide-react';
import { shortDate } from '../shared/daily/day';
import { fighterName } from '../shared/daily/rival';
import { formatScore } from '../shared/daily/score';
import { rivalCredit } from './faces';
import { Portrait } from './ui';
import { useDay } from './useDay';

function SplashSkeleton() {
  return (
    <div className="screen center" style={{ gap: 12 }} aria-busy="true" aria-label="Loading today's duel">
      <div className="skel" style={{ height: 40, width: 220 }} />
      <div className="skel" style={{ height: 18, width: 140 }} />
      <div className="skel" style={{ height: 112, width: 112, borderRadius: '50%' }} />
      <div className="skel" style={{ height: 26, width: 180 }} />
      <div className="skel" style={{ height: 52, width: 220, borderRadius: 14 }} />
    </div>
  );
}

export function Splash() {
  const { day, error, retry: load } = useDay();

  let body;
  if (error) {
    body = (
      <div className="screen center" style={{ gap: 12, textAlign: 'center' }}>
        <div className="display" style={{ fontSize: 28 }}>
          The lanterns flickered
        </div>
        <p className="hint" style={{ maxWidth: 300 }}>
          {error}
        </p>
        <button type="button" className="btn btn-gold" onClick={load}>
          <RotateCcw className="btn-icon" aria-hidden="true" /> Try again
        </button>
      </div>
    );
  } else if (!day) {
    body = <SplashSkeleton />;
  } else {
    const done = day.finish;
    const name = fighterName(day.rival.fighter);
    body = (
      <div className="screen center fade-in" style={{ gap: 10, textAlign: 'center' }}>
        <div>
          <h1 className="display" style={{ fontSize: 40, margin: 0 }}>
            Ukiyo Duels
          </h1>
          <div className="eyebrow">
            Daily duel · Day {day.dayNumber} · {shortDate(day.date)}
          </div>
        </div>
        <Portrait fighter={day.rival.fighter} size={116} />
        <div>
          <div className="display" style={{ fontSize: 26 }}>
            Can you beat the {name}?
          </div>
          <div className="dim" style={{ fontSize: 15 }}>
            {rivalCredit(day.rival)}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
          {day.me.streak > 0 && (
            <span className="chip">
              <Flame aria-hidden="true" color="#f7b93e" /> {day.me.streak}-day streak
            </span>
          )}
          <span className="chip">
            <Users aria-hidden="true" /> {day.players} {day.players === 1 ? 'player' : 'players'} today
          </span>
          {done && (
            <span className="chip">
              <Trophy aria-hidden="true" color="#f7b93e" /> {formatScore(done.score.total)} · #{done.rank} of {done.of}
            </span>
          )}
        </div>
        <button type="button" className={`btn ${done ? 'btn-gold' : ''}`} style={{ minWidth: 220, minHeight: 54, fontSize: 24 }} onClick={(e) => requestExpandedMode(e.nativeEvent, 'game')}>
          <Play className="btn-icon" aria-hidden="true" /> {done ? 'See results' : day.run ? 'Continue' : 'Play'}
        </button>
        <span className="hint" style={{ fontSize: 13 }}>
          {done ? 'A new rival arrives every day at midnight UTC.' : 'Draft 6 cards, then duel. One scored try a day.'}
        </span>
      </div>
    );
  }
  return <div className="app">{body}</div>;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>,
);
