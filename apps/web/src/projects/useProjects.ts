import { useQuery } from '@tanstack/react-query';
import { listProjects, type ProjectColor } from '../api';

export const PROJECTS_KEY = ['projects'];

export const PROJECT_COLORS: { id: ProjectColor; label: string }[] = [
  { id: 'slate', label: 'Gris' },
  { id: 'blue', label: 'Azul' },
  { id: 'teal', label: 'Turquesa' },
  { id: 'green', label: 'Verde' },
  { id: 'amber', label: 'Ámbar' },
  { id: 'red', label: 'Rojo' },
  { id: 'violet', label: 'Violeta' },
];

export const useProjects = () =>
  useQuery({
    queryKey: PROJECTS_KEY,
    queryFn: ({ signal }) => listProjects(signal),
    select: ({ items }) => items,
  });
