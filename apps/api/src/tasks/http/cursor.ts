import { isUUID } from 'class-validator';
import { AppError } from '../../shared/domain/app-error.js';
import type { TaskCursor } from '../application/ports.js';

const DECIMAL = /^-?\d{1,20}(\.\d{1,500})?$/;

export function encodeCursor(cursor: TaskCursor): string {
  return Buffer.from(`${cursor.position}|${cursor.id}`).toString('base64url');
}

export function decodeCursor(value: string): TaskCursor {
  const [position = '', id = ''] = Buffer.from(value, 'base64url').toString().split('|');
  if (!DECIMAL.test(position) || !isUUID(id)) {
    throw new AppError('invalid', 'The cursor is not valid');
  }
  return { position, id };
}
