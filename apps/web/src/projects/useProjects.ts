import { useQuery } from '@tanstack/react-query';
import { listProjects, type ProjectColor } from '../api';

export const PROJECTS_KEY = ['projects'];

export const PROJECT_COLORS: ProjectColor[] = [
  'slate',
  'blue',
  'teal',
  'green',
  'amber',
  'red',
  'violet',
];

export const useProjects = () =>
  useQuery({
    queryKey: PROJECTS_KEY,
    queryFn: ({ signal }) => listProjects(signal),
    select: ({ items }) => items,
  });
