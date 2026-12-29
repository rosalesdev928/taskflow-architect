import { ApiError, UNREACHABLE } from './http';

const dateTime = new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium', timeStyle: 'short' });

export const formatDateTime = (iso: string): string => dateTime.format(new Date(iso));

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
