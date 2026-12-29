import { ApiError, UNREACHABLE } from './http';

const dateTime = new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium', timeStyle: 'short' });

export const formatDateTime = (iso: string): string => dateTime.format(new Date(iso));

const day = new Intl.DateTimeFormat('es-PE', { day: 'numeric', month: 'short' });
const dayAndYear = new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium' });

// Without a time, the browser would read the day as UTC and could show the previous one.
const parseDay = (date: string): Date => new Date(`${date}T00:00`);

export const formatDay = (date: string): string => day.format(parseDay(date));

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
  const text = (due.getFullYear() === now.getFullYear() ? day : dayAndYear).format(due);
  if (isDone) return { text, state: 'later' };
  if (days < 0) return { text: `Venció el ${text}`, state: 'late' };
  if (days === 0) return { text: 'Vence hoy', state: 'soon' };
  if (days === 1) return { text: 'Vence mañana', state: 'soon' };
  return { text, state: 'later' };
}

const UNITS = [
  { seconds: 86_400, one: 'día', many: 'días' },
  { seconds: 3_600, one: 'hora', many: 'horas' },
  { seconds: 60, one: 'minuto', many: 'minutos' },
  { seconds: 1, one: 'segundo', many: 'segundos' },
];

/** The largest unit and the next one: "2 días y 3 horas". */
export function formatDuration(seconds: number): string {
  let rest = Math.round(seconds);
  const first = UNITS.findIndex((unit) => rest >= unit.seconds);
  if (first === -1) return 'menos de 1 segundo';
  const parts: string[] = [];
  for (const unit of UNITS.slice(first, first + 2)) {
    const amount = Math.floor(rest / unit.seconds);
    rest %= unit.seconds;
    if (amount > 0) parts.push(`${amount} ${amount === 1 ? unit.one : unit.many}`);
  }
  return parts.join(' y ');
}

/** A general message; screens handle first the statuses that mean something specific to them. */
export function describeError(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Ocurrió un error inesperado. Inténtalo de nuevo.';
  switch (error.status) {
    case UNREACHABLE:
      return 'No pudimos conectarnos con el servidor. Revisa tu conexión e inténtalo de nuevo.';
    case 400:
      return 'Hay datos que no son válidos. Revísalos e inténtalo de nuevo.';
    case 401:
      return 'Tu sesión terminó. Inicia sesión de nuevo.';
    case 429: {
      const wait = error.retryAfterSeconds;
      return `Hiciste demasiadas solicitudes. Espera ${wait ? formatDuration(wait) : 'un momento'} e inténtalo de nuevo.`;
    }
    default: {
      const reference = error.requestId ? ` Código de referencia: ${error.requestId}.` : '';
      return `Ocurrió un error inesperado. Inténtalo de nuevo.${reference}`;
    }
  }
}

/** Whether the API rejected this field. Its messages start with the name of the field. */
export const rejectedField = (error: unknown, field: string): boolean =>
  error instanceof ApiError && error.errors.some((message) => message.startsWith(`${field} `));
