// The thin top line every game screen shares: the day, and what kind of run this is.
import { Flame } from 'lucide-react';
import type { DayState } from '../../shared/api';
import { shortDate } from '../../shared/daily/day';
import type { Mode } from '../useRun';

/** `streak` overrides the day's count once a finished run has moved it on. */
export function Header({ day, mode, streak = day.me.streak }: { day: DayState; mode: Mode; streak?: number }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 28 }}>
      <span className="eyebrow">
        Ukiyo Duels · Day {day.dayNumber} · {shortDate(day.date)}
      </span>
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
    </div>
  );
}
