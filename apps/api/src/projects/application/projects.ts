import { randomUUID } from 'node:crypto';
import type { Clock } from '../../shared/application/clock.js';
import { AppError } from '../../shared/domain/app-error.js';
import {
  createProject,
  editProject,
  MAX_PROJECTS,
  type Project,
  type ProjectChanges,
  type ProjectColor,
} from '../domain/project.js';

export interface ProjectRepository {
  /** False when the user already has `limit` projects. */
  insert(project: Project, limit: number): Promise<boolean>;
  find(userId: string, id: string): Promise<Project | null>;
  /** By name. */
  list(userId: string): Promise<Project[]>;
  update(project: Project): Promise<boolean>;
  /** Its tasks stay, without a project. */
  delete(userId: string, id: string): Promise<boolean>;
}

const notFound = () => new AppError('not_found', 'Project not found');

export class CreateProject {
  constructor(
    private readonly projects: ProjectRepository,
    private readonly now: Clock,
  ) {}

  async execute(input: {
    userId: string;
    name: string;
    color?: ProjectColor | undefined;
  }): Promise<Project> {
    const project = createProject({ id: randomUUID(), ...input }, this.now());
    if (!(await this.projects.insert(project, MAX_PROJECTS))) {
      throw new AppError('conflict', `You can have up to ${MAX_PROJECTS} projects`);
    }
    return project;
  }
}

export class ListProjects {
  constructor(private readonly projects: ProjectRepository) {}

  execute(userId: string): Promise<Project[]> {
    return this.projects.list(userId);
  }
}

export class GetProject {
  constructor(private readonly projects: ProjectRepository) {}

  async execute(userId: string, id: string): Promise<Project> {
    const project = await this.projects.find(userId, id);
    if (!project) throw notFound();
    return project;
  }
}

export class EditProject {
  constructor(private readonly projects: ProjectRepository) {}

  async execute(userId: string, id: string, changes: ProjectChanges): Promise<Project> {
    const current = await new GetProject(this.projects).execute(userId, id);
    const edited = editProject(current, changes);
    if (!(await this.projects.update(edited))) throw notFound();
    return edited;
  }
}

export class DeleteProject {
  constructor(private readonly projects: ProjectRepository) {}

  async execute(userId: string, id: string): Promise<void> {
    if (!(await this.projects.delete(userId, id))) throw notFound();
  }
}
