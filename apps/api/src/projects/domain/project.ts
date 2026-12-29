import { AppError } from '../../shared/domain/app-error.js';

export const PROJECT_COLORS = ['slate', 'blue', 'teal', 'green', 'amber', 'red', 'violet'] as const;
export type ProjectColor = (typeof PROJECT_COLORS)[number];

export const MAX_PROJECTS = 50;

export interface Project {
  readonly id: string;
  readonly userId: string;
  readonly name: string;
  readonly color: ProjectColor;
  readonly createdAt: Date;
}

export interface ProjectChanges {
  name?: string | undefined;
  color?: ProjectColor | undefined;
}

export function createProject(
  input: { id: string; userId: string; name: string; color?: ProjectColor | undefined },
  now: Date,
): Project {
  return {
    id: input.id,
    userId: input.userId,
    name: normalizeName(input.name),
    color: input.color ?? 'blue',
    createdAt: now,
  };
}

export function editProject(project: Project, changes: ProjectChanges): Project {
  return {
    ...project,
    name: changes.name === undefined ? project.name : normalizeName(changes.name),
    color: changes.color ?? project.color,
  };
}

function normalizeName(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '') throw new AppError('invalid', 'The name cannot be empty');
  return trimmed;
}
