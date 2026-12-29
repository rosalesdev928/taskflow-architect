import { describe, expect, it } from 'vitest';
import type { TaskRepository } from '../../src/tasks/application/ports.js';
import { EditTask } from '../../src/tasks/application/update-task.js';
import { createTask, type Task } from '../../src/tasks/domain/task.js';

const now = () => new Date('2026-01-01T10:00:00Z');
const task = createTask({ id: 'task-1', userId: 'user-1', title: 'Original' }, now());
const ref = { userId: 'user-1', id: 'task-1', version: 1 };

function repository(overrides: Partial<TaskRepository> = {}) {
  const saved: Task[] = [];
  const tasks: TaskRepository = {
    insert: async (inserted) => ({ task: inserted, created: true }),
    find: async (userId, id) => (userId === task.userId && id === task.id ? task : null),
    list: async () => [],
    summarize: async () => {
      throw new Error('not used');
    },
    update: async (updated) => {
      saved.push(updated);
      return true;
    },
    delete: async () => null,
    ...overrides,
  };
  return { tasks, saved };
}

describe('EditTask', () => {
  it('stores the edited task', async () => {
    const { tasks, saved } = repository();
    await new EditTask(tasks, now).execute(ref, { title: 'Changed' });
    expect(saved).toMatchObject([{ title: 'Changed', version: 2 }]);
  });

  it('rejects a stale version without writing', async () => {
    const { tasks, saved } = repository();
    const edit = new EditTask(tasks, now).execute({ ...ref, version: 7 }, { title: 'Changed' });
    await expect(edit).rejects.toMatchObject({ code: 'conflict' });
    expect(saved).toEqual([]);
  });

  it('reports a conflict when another request wins the write', async () => {
    const { tasks } = repository({ update: async () => false });
    const edit = new EditTask(tasks, now).execute(ref, { title: 'Changed' });
    await expect(edit).rejects.toMatchObject({ code: 'conflict' });
  });

  it("hides another user's task", async () => {
    const { tasks } = repository();
    const edit = new EditTask(tasks, now).execute({ ...ref, userId: 'user-2' }, {});
    await expect(edit).rejects.toMatchObject({ code: 'not_found' });
  });
});
