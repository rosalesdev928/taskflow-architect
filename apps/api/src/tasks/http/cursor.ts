import { isUUID } from 'class-validator';
import { AppError } from '../../shared/domain/app-error.js';
import type { TaskCursor } from '../application/ports.js';

export function encodeCursor(cursor: TaskCursor): string {
  return Buffer.from(`${cursor.createdAt.toISOString()}|${cursor.id}`).toString('base64url');
}

export function decodeCursor(value: string): TaskCursor {
  const [date = '', id = ''] = Buffer.from(value, 'base64url').toString().split('|');
  const createdAt = new Date(date);
  // Dates beyond four-digit years are valid in JavaScript but may not fit in PostgreSQL.
  if (!/^\d{4}-/.test(date) || Number.isNaN(createdAt.getTime()) || !isUUID(id)) {
    throw new AppError('invalid', 'The cursor is not valid');
  }
  return { createdAt, id };
}
