import { describe, expect, it } from 'vitest';
import type { UnitOfWork } from '../../src/shared/application/unit-of-work.js';
import type { TaskRepository, TaskStores } from '../../src/tasks/application/ports.js';
import { EditTask } from '../../src/tasks/application/update-task.js';
import type { Activity } from '../../src/tasks/domain/activity.js';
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
    positionAfter: async () => '1',
    delete: async () => null,
    ...overrides,
  };
  const activity: Activity[] = [];
  const stores: TaskStores = {
    tasks,
    activity: {
      append: async (_id, entry) => void activity.push(entry),
      list: async () => activity,
    },
    events: { append: async () => {} },
  };
  const unitOfWork: UnitOfWork<TaskStores> = { run: (work) => work(stores) };
  return { unitOfWork, saved, activity };
}

describe('EditTask', () => {
  it('stores the edited task', async () => {
    const { unitOfWork, saved } = repository();
    await new EditTask(unitOfWork, now).execute(ref, { title: 'Changed' });
    expect(saved).toMatchObject([{ title: 'Changed', version: 2 }]);
  });

  it('records which fields changed, and nothing if none did', async () => {
    const { unitOfWork, activity } = repository();
    const edit = new EditTask(unitOfWork, now);
    await edit.execute(ref, { title: 'Changed', priority: 'medium', labels: ['web'] });
    await edit.execute(ref, { title: 'Original' });
    expect(activity).toEqual([{ type: 'edited', at: now(), fields: ['title', 'labels'] }]);
  });

  it('rejects a stale version without writing', async () => {
    const { unitOfWork, saved } = repository();
    const edit = new EditTask(unitOfWork, now).execute(
      { ...ref, version: 7 },
      { title: 'Changed' },
    );
    await expect(edit).rejects.toMatchObject({ code: 'conflict' });
    expect(saved).toEqual([]);
  });

  it('reports a conflict when another request wins the write', async () => {
    const { unitOfWork } = repository({ update: async () => false });
    const edit = new EditTask(unitOfWork, now).execute(ref, { title: 'Changed' });
    await expect(edit).rejects.toMatchObject({ code: 'conflict' });
  });

  it("hides another user's task", async () => {
    const { unitOfWork } = repository();
    const edit = new EditTask(unitOfWork, now).execute({ ...ref, userId: 'user-2' }, {});
    await expect(edit).rejects.toMatchObject({ code: 'not_found' });
  });
});
