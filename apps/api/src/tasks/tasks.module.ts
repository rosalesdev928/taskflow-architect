import { Module, type Provider, type Type } from '@nestjs/common';
import type { Clock } from '../shared/application/clock.js';
import { DB, type Db } from '../shared/infrastructure/database.js';
import { CreateTask } from './application/create-task.js';
import { DeleteTask } from './application/delete-task.js';
import { GetTask } from './application/get-task.js';
import { ListTasks } from './application/list-tasks.js';
import { TASK_REPOSITORY, type TaskRepository } from './application/ports.js';
import { ChangeTaskStatus, EditTask } from './application/update-task.js';
import { TasksController } from './http/tasks.controller.js';
import { KyselyTaskRepository } from './infrastructure/kysely-task.repository.js';

// Use cases are plain classes; this is the only place that binds them to Nest.
const useCase = (UseCase: new (tasks: TaskRepository, now: Clock) => object): Provider => ({
  provide: UseCase as Type,
  inject: [TASK_REPOSITORY],
  useFactory: (tasks: TaskRepository) => new UseCase(tasks, () => new Date()),
});

@Module({
  controllers: [TasksController],
  providers: [
    {
      provide: TASK_REPOSITORY,
      inject: [DB],
      useFactory: (db: Db) => new KyselyTaskRepository(db),
    },
    ...[CreateTask, ListTasks, GetTask, EditTask, ChangeTaskStatus, DeleteTask].map(useCase),
  ],
})
export class TasksModule {}
