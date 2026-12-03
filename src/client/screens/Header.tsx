// The thin top line every game screen shares: the day, what kind of run this is, and an optional
// action on the right (the draft's "How to play").
import type { ReactNode } from 'react';
import { Flame } from 'lucide-react';
import type { DayState } from '../../shared/api';
import { shortDate } from '../../shared/daily/day';
import type { Mode } from '../useRun';
import './screens.css';

/** `streak` overrides the day's count once a finished run has moved it on. */
export function Header({ day, mode, streak = day.me.streak, action }: { day: DayState; mode: Mode; streak?: number; action?: ReactNode }) {
  return (
    <div className="app-header">
      <span className="eyebrow app-header-day">
        <span className="app-header-brand">Ukiyo Duels · </span>Day {day.dayNumber} · {shortDate(day.date)}
      </span>
      <span className="app-header-right">
        {mode === 'ranked' ? (
          streak > 0 && (
            <span className="chip" title="Days in a row you have played">
              <Flame aria-hidden="true" color="#f7b93e" /> {streak}-day streak
            </span>
          )
        ) : (
          <span className="chip" style={{ background: '#3a2f24' }}>
            {mode === 'practice' ? 'Practice, not scored' : 'Guest, not saved'}
          </span>
        )}
        {action}
      </span>
    </div>
  );
}
