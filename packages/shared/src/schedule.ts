import { DAY_NAMES } from './db';
import type { Frequency } from './types';

/**
 * Calendar dates as YYYY-MM-DD strings, matching Postgres `date` columns. These use the
 * device's local calendar, never UTC, so "tomorrow" means tomorrow where the person is.
 */

export function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Parses YYYY-MM-DD as a local date at midnight. */
export function fromIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(iso: string, days: number): string {
  const date = fromIsoDate(iso);
  date.setDate(date.getDate() + days);
  return toIsoDate(date);
}

export function dayOfWeek(iso: string): number {
  return fromIsoDate(iso).getDay();
}

/** First date on or after `fromIso` that falls on `day` (0 = Sunday). Same rule as book_service(). */
export function firstVisitDate(fromIso: string, day: number): string {
  return addDays(fromIso, (day - dayOfWeek(fromIso) + 7) % 7);
}

/** "Today", "Tomorrow", or e.g. "Tue, Dec 8". */
export function formatVisitDate(iso: string, todayIso: string = toIsoDate(new Date())): string {
  if (iso === todayIso) return 'Today';
  if (iso === addDays(todayIso, 1)) return 'Tomorrow';
  return shortDate(iso);
}

/** e.g. "Tue, Dec 8". */
export function shortDate(iso: string): string {
  return fromIsoDate(iso).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

/** e.g. "Every Tuesday", "Mondays and Thursdays", "Every other Friday", "One time on Sat, Dec 12". */
export function describeSchedule(frequency: Frequency, preferredDay: number, startIso: string): string {
  const day = DAY_NAMES[preferredDay];
  switch (frequency) {
    case 'twice_weekly':
      return `${day}s and ${DAY_NAMES[(preferredDay + 3) % 7]}s`;
    case 'weekly':
      return `Every ${day}`;
    case 'biweekly':
      return `Every other ${day}`;
    case 'one_time':
      return `One time on ${shortDate(startIso)}`;
  }
}
