// The daily calendar: every game day is a UTC date string ("2026-12-03"). Day 1 is 2026-12-01.
// A day's seed is derived from its date only, so every player (and the server) gets the same draft.
import { DAY_REROLLS } from './rerolls';

export const DAY_ONE = '2026-12-01';
const DAY_MS = 86_400_000;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isDate(s: unknown): s is string {
  return typeof s === 'string' && DATE_RE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
}

/** The UTC date of a moment, as "YYYY-MM-DD". */
export function utcDate(now: Date): string {
  return now.toISOString().slice(0, 10);
}

function epochDay(date: string): number {
  return Math.round(Date.parse(`${date}T00:00:00Z`) / DAY_MS);
}

/** Day 1 is DAY_ONE; the day before it is Day 0 (dev posts only). */
export function dayNumber(date: string): number {
  return epochDay(date) - epochDay(DAY_ONE) + 1;
}

export function addDays(date: string, n: number): string {
  return new Date((epochDay(date) + n) * DAY_MS).toISOString().slice(0, 10);
}

/** Days from `a` to `b` (positive when b is later). */
export function daysBetween(a: string, b: string): number {
  return epochDay(b) - epochDay(a);
}

/** The date before any reroll: `ukiyo-daily:<date>`. */
export function baseSeed(date: string): string {
  return `ukiyo-daily:${date}`;
}

/**
 * The seed everyone plays on `date`. A day whose fallback rival fell outside the fair band in the
 * balance sim is rerolled to `<base>:r<k>` (k from DAY_REROLLS, written by `npm run sim`).
 */
export function daySeed(date: string): string {
  const k = DAY_REROLLS[date] ?? 0;
  return k > 0 ? `${baseSeed(date)}:r${k}` : baseSeed(date);
}

/** "Dec 3" — the short date the splash and result card print. */
export function shortDate(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}
