import { Module, type Provider, type Type } from '@nestjs/common';
import { KyselyEventOutbox } from '../outbox/infrastructure/kysely-event-outbox.js';
import type { Clock } from '../shared/application/clock.js';
import type { UnitOfWork } from '../shared/application/unit-of-work.js';
import { DB, type Db } from '../shared/infrastructure/database.js';
import { KyselyUnitOfWork } from '../shared/infrastructure/kysely-unit-of-work.js';
import { CreateTask } from './application/create-task.js';
import { DeleteTask } from './application/delete-task.js';
import { GetTask } from './application/get-task.js';
import { ListTasks } from './application/list-tasks.js';
import type { TaskRepository, TaskStores } from './application/ports.js';
import { SummarizeTasks } from './application/summarize-tasks.js';
import { ChangeTaskStatus, EditTask } from './application/update-task.js';
import { TasksController } from './http/tasks.controller.js';
import { KyselyTaskRepository } from './infrastructure/kysely-task.repository.js';

const now: Clock = () => new Date();

// Use cases are plain classes; this file is the only one that binds them to Nest.
const onRepository = (UseCase: new (tasks: TaskRepository, now: Clock) => object): Provider => ({
  provide: UseCase as Type,
  inject: [DB],
  useFactory: (db: Db) => new UseCase(new KyselyTaskRepository(db), now),
});

/** For changes that also publish an event. */
const onUnitOfWork = (
  UseCase: new (unitOfWork: UnitOfWork<TaskStores>, now: Clock) => object,
): Provider => ({
  provide: UseCase as Type,
  inject: [DB],
  useFactory: (db: Db) =>
    new UseCase(
      new KyselyUnitOfWork(db, (tx) => ({
        tasks: new KyselyTaskRepository(tx),
        events: new KyselyEventOutbox(tx),
      })),
      now,
    ),
});

@Module({
  controllers: [TasksController],
  providers: [
    ...[ListTasks, GetTask, SummarizeTasks, EditTask].map(onRepository),
    ...[CreateTask, ChangeTaskStatus, DeleteTask].map(onUnitOfWork),
  ],
})
export class TasksModule {}
