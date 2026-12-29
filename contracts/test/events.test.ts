import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { describe, expect, it } from 'vitest';
import schema from '../events.v1.schema.json' with { type: 'json' };

const ajv = new Ajv2020({ allErrors: true, strict: true, strictTypes: false });
addFormats(ajv);
const isValid = ajv.compile(schema);

const id = '3f1c9a52-6c1e-4b8e-9b57-0d5f6a7c8e90';
const at = '2026-01-15T10:00:00.000Z';
const task = {
  taskId: id,
  userId: id,
  version: 1,
  createdAt: at,
  completedAt: null,
  deletedAt: null,
};
const event = (type: string, data: object, overrides: object = {}) => ({
  eventId: id,
  type,
  schemaVersion: 1,
  occurredAt: at,
  correlationId: 'req-1',
  data,
  ...overrides,
});

describe('events v1 contract', () => {
  it.each([
    ['task.created', task],
    ['task.completed', { ...task, version: 2, completedAt: at }],
    ['task.reopened', { ...task, version: 3 }],
    ['task.deleted', { ...task, version: 4, deletedAt: at }],
    ['task.deleted', { ...task, version: 4, completedAt: at, deletedAt: at }],
    ['report.requested', { reportId: id, userId: id }],
  ])('accepts %s', (type, data) => {
    expect(isValid(event(type, data)), JSON.stringify(isValid.errors)).toBe(true);
  });

  it.each([
    ['an unknown type', event('task.archived', task)],
    ['another schema version', event('task.created', task, { schemaVersion: 2 })],
    ['a missing correlation id', event('task.created', task, { correlationId: undefined })],
    ['a completed event without completedAt', event('task.completed', task)],
    ['a reopened event with completedAt', event('task.reopened', { ...task, completedAt: at })],
    ['a deleted event without deletedAt', event('task.deleted', task)],
    ['version zero', event('task.created', { ...task, version: 0 })],
    ['a malformed date', event('task.completed', { ...task, completedAt: 'yesterday' })],
    ['a malformed id', event('task.created', { ...task, taskId: '42' })],
    ['undeclared task fields', event('task.created', { ...task, title: 'private' })],
    ['task data in a report request', event('report.requested', task)],
  ])('rejects %s', (_case, payload) => {
    expect(isValid(JSON.parse(JSON.stringify(payload)))).toBe(false);
  });
});
