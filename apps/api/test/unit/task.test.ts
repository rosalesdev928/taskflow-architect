import { describe, expect, it } from 'vitest';
import {
  changeTaskStatus,
  createTask,
  editTask,
  type Task,
  type TaskStatus,
} from '../../src/tasks/domain/task.js';

const t0 = new Date('2026-01-01T10:00:00Z');
const t1 = new Date('2026-01-01T11:00:00Z');
const newTask = () => createTask({ id: 'task-1', userId: 'user-1', title: '  Ship it  ' }, t0);
const inStatus = (status: TaskStatus): Task => ({
  ...newTask(),
  status,
  completedAt: status === 'completed' ? t0 : null,
});

describe('task', () => {
  it('starts pending at version 1 with a trimmed title', () => {
    expect(newTask()).toMatchObject({
      title: 'Ship it',
      description: '',
      status: 'pending',
      version: 1,
      completedAt: null,
    });
  });

  it('rejects a blank title', () => {
    expect(() => createTask({ id: 'a', userId: 'b', title: '   ' }, t0)).toThrow('empty');
    expect(() => editTask(newTask(), { title: ' ' }, t1)).toThrow('empty');
  });

  it('keeps the fields that an edit leaves out', () => {
    const edited = editTask({ ...newTask(), description: 'before' }, { title: 'New' }, t1);
    expect(edited).toMatchObject({
      title: 'New',
      description: 'before',
      version: 2,
      updatedAt: t1,
    });
    expect(editTask(edited, { description: '' }, t1)).toMatchObject({
      title: 'New',
      description: '',
    });
  });

  it('cleans the labels and limits them', () => {
    const labels = (values: string[]) => editTask(newTask(), { labels: values }, t1).labels;
    expect(labels([' Web ', 'web', '  ', 'API'])).toEqual(['Web', 'API']);
    expect(() => labels(['a', 'b', 'c', 'd', 'e', 'f'])).toThrow('up to 5');
  });

  it('clears the due date only when asked to', () => {
    const planned = editTask(newTask(), { dueDate: '2026-02-01', priority: 'high' }, t1);
    expect(editTask(planned, { title: 'x' }, t1)).toMatchObject({
      dueDate: '2026-02-01',
      priority: 'high',
    });
    expect(editTask(planned, { dueDate: null }, t1).dueDate).toBeNull();
  });

  it.each<[TaskStatus, TaskStatus]>([
    ['pending', 'in_progress'],
    ['pending', 'completed'],
    ['in_progress', 'pending'],
    ['in_progress', 'completed'],
    ['completed', 'pending'],
    ['completed', 'in_progress'],
  ])('allows %s -> %s', (from, to) => {
    expect(changeTaskStatus(inStatus(from), to, t1)).toMatchObject({
      status: to,
      version: 2,
      completedAt: to === 'completed' ? t1 : null,
    });
  });

  it.each<[TaskStatus, TaskStatus]>([
    ['pending', 'pending'],
    ['in_progress', 'in_progress'],
    ['completed', 'completed'],
  ])('rejects %s -> %s', (from, to) => {
    expect(() => changeTaskStatus(inStatus(from), to, t1)).toThrow('already');
  });
});
