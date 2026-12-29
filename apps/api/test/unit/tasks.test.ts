import { beforeEach, describe, expect, it } from 'vitest';
import type { IntegrationEvent } from '../../src/shared/application/events.js';
import type { UnitOfWork } from '../../src/shared/application/unit-of-work.js';
import { CreateTask } from '../../src/tasks/application/create-task.js';
import { DeleteTask } from '../../src/tasks/application/delete-task.js';
import type { TaskRepository, TaskStores } from '../../src/tasks/application/ports.js';
import { ChangeTaskStatus, EditTask, PlaceTask } from '../../src/tasks/application/update-task.js';
import type { Activity } from '../../src/tasks/domain/activity.js';
import { createTask, type Task, type TaskStatus } from '../../src/tasks/domain/task.js';

const now = () => new Date('2026-01-01T10:00:00Z');
const original = createTask({ id: 'task-1', userId: 'user-1', title: 'Original' }, now());
const ref = { userId: 'user-1', id: 'task-1', version: 1 };

let stored: Task | null;
let activity: Activity[];
let events: IntegrationEvent[];
let tasks: TaskRepository;
let unitOfWork: UnitOfWork<TaskStores>;

/** Everything a use case needs, in memory. */
beforeEach(() => {
  stored = original;
  activity = [];
  events = [];
  const find = async (userId: string, id: string) =>
    stored?.userId === userId && stored.id === id ? stored : null;
  tasks = {
    insert: async (task) => {
      stored = task;
      return { task, created: true };
    },
    find,
    findForUpdate: find,
    list: async () => [],
    summarize: async () => {
      throw new Error('not used');
    },
    update: async (task) => {
      stored = task;
      return true;
    },
    positionAfter: async () => '7',
    delete: async (userId, id) => {
      const task = await find(userId, id);
      stored = null;
      return task;
    },
  };
  const stores: TaskStores = {
    tasks,
    activity: {
      append: async (_id, entry) => void activity.push(entry),
      list: async () => activity,
    },
    events: { append: async (event) => void events.push(event) },
  };
  unitOfWork = { run: (work) => work(stores) };
});

describe('EditTask', () => {
  it('stores the edited task, and tells no other service', async () => {
    await new EditTask(unitOfWork, now).execute(ref, { title: 'Changed' });
    expect(stored).toMatchObject({ title: 'Changed', version: 2 });
    expect(events).toEqual([]);
  });

  it('records which fields changed, and nothing if none did', async () => {
    const edit = new EditTask(unitOfWork, now);
    await edit.execute(ref, { title: 'Changed', priority: 'medium', labels: ['web'] });
    await edit.execute({ ...ref, version: 2 }, { title: 'Changed' });
    expect(activity).toEqual([{ type: 'edited', at: now(), fields: ['title', 'labels'] }]);
  });

  it('rejects a stale version without writing', async () => {
    const edit = new EditTask(unitOfWork, now).execute({ ...ref, version: 7 }, { title: 'x' });
    await expect(edit).rejects.toMatchObject({ code: 'conflict' });
    expect(stored).toBe(original);
  });

  it('reports a conflict when another request wins the write', async () => {
    tasks.update = async () => false;
    const edit = new EditTask(unitOfWork, now).execute(ref, { title: 'Changed' });
    await expect(edit).rejects.toMatchObject({ code: 'conflict' });
    expect(activity).toEqual([]);
  });

  it("hides another user's task", async () => {
    const edit = new EditTask(unitOfWork, now).execute({ ...ref, userId: 'user-2' }, {});
    await expect(edit).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('ChangeTaskStatus', () => {
  it.each<[TaskStatus, TaskStatus, string[]]>([
    ['pending', 'in_progress', []],
    ['pending', 'completed', ['task.completed']],
    ['completed', 'in_progress', ['task.reopened']],
  ])('from %s to %s publishes %j', async (from, to, types) => {
    stored = { ...original, status: from };
    await new ChangeTaskStatus(unitOfWork, now).execute(ref, to);
    expect(events.map(({ type }) => type)).toEqual(types);
    expect(activity).toEqual([{ type: 'status_changed', at: now(), from, to }]);
  });
});

describe('PlaceTask', () => {
  it('moves the task to the position that the repository gives', async () => {
    const place = { status: 'completed', afterId: 'task-2' } as const;
    await new PlaceTask(unitOfWork, now).execute(ref, place);
    expect(stored).toMatchObject({ status: 'completed', position: '7', completedAt: now() });
    expect(events).toMatchObject([{ type: 'task.completed', data: { version: 2 } }]);
  });

  it('reports a conflict when the task above is gone', async () => {
    tasks.positionAfter = async () => null;
    const place = { status: 'pending', afterId: 'task-2' } as const;
    const move = new PlaceTask(unitOfWork, now).execute(ref, place);
    await expect(move).rejects.toMatchObject({ code: 'conflict' });
    expect(stored).toBe(original);
  });
});

describe('CreateTask', () => {
  const input = { userId: 'user-1', title: 'New', idempotencyKey: 'key' };

  it('stores the task and publishes that it exists', async () => {
    const { task } = await new CreateTask(unitOfWork, now).execute(input);
    expect(stored).toBe(task);
    expect(events).toMatchObject([{ type: 'task.created', data: { taskId: task.id } }]);
  });

  it('publishes nothing when the request was a repetition', async () => {
    tasks.insert = async () => ({ task: original, created: false });
    const { task } = await new CreateTask(unitOfWork, now).execute(input);
    expect(task).toBe(original);
    expect([...events, ...activity]).toEqual([]);
  });

  it('refuses a key that was used for another task', async () => {
    tasks.insert = async () => 'key_reused';
    const create = new CreateTask(unitOfWork, now).execute(input);
    await expect(create).rejects.toMatchObject({ code: 'unprocessable' });
  });
});

describe('DeleteTask', () => {
  it('publishes the deletion as one more version, so it wins over earlier events', async () => {
    await new DeleteTask(unitOfWork, now).execute('user-1', 'task-1');
    expect(stored).toBeNull();
    expect(events).toMatchObject([{ type: 'task.deleted', data: { version: 2 } }]);
  });

  it("does not find another user's task", async () => {
    const remove = new DeleteTask(unitOfWork, now).execute('user-2', 'task-1');
    await expect(remove).rejects.toMatchObject({ code: 'not_found' });
    expect(events).toEqual([]);
  });
});
