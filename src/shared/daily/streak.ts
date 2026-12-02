// Streaks: consecutive UTC days with a finished ranked run, counted on the day's own date.
import { daysBetween } from './day';

export type StreakRecord = { last: string; streak: number; best: number };

/** The record after finishing the ranked run of `date`. Finishing the same day twice changes nothing. */
export function advanceStreak(prev: StreakRecord | null, date: string): StreakRecord {
  if (!prev) return { last: date, streak: 1, best: 1 };
  const gap = daysBetween(prev.last, date);
  if (gap <= 0) return prev; // same day, or an older day's post played late: never moves a streak back
  const streak = gap === 1 ? prev.streak + 1 : 1;
  return { last: date, streak, best: Math.max(prev.best, streak) };
}

/** The streak to show on `today`: still alive if the last run was today or yesterday, else 0. */
export function liveStreak(rec: StreakRecord | null, today: string): number {
  if (!rec) return 0;
  const gap = daysBetween(rec.last, today);
  return gap === 0 || gap === 1 ? rec.streak : 0;
}

export function streakFlair(streak: number): string {
  return streak === 1 ? '1-day streak' : `${streak}-day streak`;
}
