import { Module, type Provider, type Type } from '@nestjs/common';
import type { Clock } from '../shared/application/clock.js';
import { DB, type Db } from '../shared/infrastructure/database.js';
import {
  CreateProject,
  DeleteProject,
  EditProject,
  GetProject,
  ListProjects,
  type ProjectRepository,
} from './application/projects.js';
import { ProjectsController } from './http/projects.controller.js';
import { KyselyProjectRepository } from './infrastructure/kysely-project.repository.js';

const now: Clock = () => new Date();

const useCase = (UseCase: new (projects: ProjectRepository, now: Clock) => object): Provider => ({
  provide: UseCase as Type,
  inject: [DB],
  useFactory: (db: Db) => new UseCase(new KyselyProjectRepository(db), now),
});

@Module({
  controllers: [ProjectsController],
  providers: [CreateProject, ListProjects, GetProject, EditProject, DeleteProject].map(useCase),
})
export class ProjectsModule {}
