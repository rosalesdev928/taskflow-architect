import { isUUID } from 'class-validator';
import { AppError } from '../../shared/domain/app-error.js';
import type { TaskCursor } from '../application/ports.js';

// Four-digit years only: JavaScript accepts dates that PostgreSQL cannot store.
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;

export function encodeCursor(cursor: TaskCursor): string {
  return Buffer.from(`${cursor.createdAt.toISOString()}|${cursor.id}`).toString('base64url');
}

export function decodeCursor(value: string): TaskCursor {
  const [date = '', id = ''] = Buffer.from(value, 'base64url').toString().split('|');
  const createdAt = new Date(date);
  if (!ISO_DATE.test(date) || Number.isNaN(createdAt.getTime()) || !isUUID(id)) {
    throw new AppError('invalid', 'The cursor is not valid');
  }
  return { createdAt, id };
}
