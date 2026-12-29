import { ApiError, UNREACHABLE } from './http';
import { t } from './i18n';

const formatDate = (date: Date, options: Intl.DateTimeFormatOptions): string =>
  new Intl.DateTimeFormat(t.locale, options).format(date);

export const formatDateTime = (iso: string): string =>
  formatDate(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' });

const DAY = { day: 'numeric', month: 'short' } as const;

// Without a time, the browser would read the day as UTC and could show the previous one.
const parseDay = (date: string): Date => new Date(`${date}T00:00`);

export const formatDay = (date: string): string => formatDate(parseDay(date), DAY);

/** How a due date reads today, and how much it should stand out. */
export function describeDueDate(
  date: string,
  isDone: boolean,
  now = new Date(),
): { text: string; state: 'later' | 'soon' | 'late' } {
  const due = parseDay(date);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  // Rounded, because a day has 23 or 25 hours when the clocks change.
  const days = Math.round((due.getTime() - today.getTime()) / 86_400_000);
  const text = formatDate(
    due,
    due.getFullYear() === now.getFullYear() ? DAY : { dateStyle: 'medium' },
  );
  if (isDone) return { text, state: 'later' };
  if (days < 0) return { text: t.dates.overdue(text), state: 'late' };
  if (days === 0) return { text: t.dates.today, state: 'soon' };
  if (days === 1) return { text: t.dates.tomorrow, state: 'soon' };
  return { text, state: 'later' };
}

const UNITS = [
  { seconds: 86_400, name: 'day' },
  { seconds: 3_600, name: 'hour' },
  { seconds: 60, name: 'minute' },
  { seconds: 1, name: 'second' },
] as const;

/** The largest unit and the next one: "2 days and 3 hours". */
export function formatDuration(seconds: number): string {
  let rest = Math.round(seconds);
  const first = UNITS.findIndex((unit) => rest >= unit.seconds);
  if (first === -1) return t.dates.underOneSecond;
  const parts: string[] = [];
  for (const unit of UNITS.slice(first, first + 2)) {
    const amount = Math.floor(rest / unit.seconds);
    rest %= unit.seconds;
    if (amount > 0) parts.push(`${amount} ${t.dates.units[unit.name][amount === 1 ? 0 : 1]}`);
  }
  return parts.join(t.dates.and);
}

/** A general message; screens handle first the statuses that mean something specific to them. */
export function describeError(error: unknown): string {
  if (!(error instanceof ApiError)) return t.errors.unexpected;
  switch (error.status) {
    case UNREACHABLE:
      return t.errors.unreachable;
    case 400:
      return t.errors.invalid;
    case 401:
      return t.errors.signedOut;
    case 429: {
      const wait = error.retryAfterSeconds;
      return t.errors.tooMany(wait ? formatDuration(wait) : t.errors.aMoment);
    }
    default: {
      const reference = error.requestId ? t.errors.reference(error.requestId) : '';
      return `${t.errors.unexpected}${reference}`;
    }
  }
}

/** Whether the API rejected this field. Its messages start with the name of the field. */
export const rejectedField = (error: unknown, field: string): boolean =>
  error instanceof ApiError && error.errors.some((message) => message.startsWith(`${field} `));
