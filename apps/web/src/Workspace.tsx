import { useMutation, useQuery } from '@tanstack/react-query';
import { ChartColumn, Kanban, List, LogOut, Pencil, Plus, Search } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getMe, type Project, type TaskPriority } from './api';
import { describeError } from './format';
import { LanguageSwitch, t } from './i18n';
import { useNotify } from './notify';
import { Overview } from './overview/Overview';
import { ProjectDialog } from './projects/ProjectDialog';
import { useProjects } from './projects/useProjects';
import { logout } from './session';
import { PRIORITIES } from './tasks/labels';
import { TasksView } from './tasks/TasksView';
import { ThemeSwitch } from './theme';
import { Brand, ErrorNotice } from './ui';

const SECTIONS = [
  { hash: '#tablero', name: 'board', Icon: Kanban },
  { hash: '#lista', name: 'list', Icon: List },
  { hash: '#resumen', name: 'overview', Icon: ChartColumn },
] as const;
const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/;
const SEARCH_DELAY_MS = 250;
const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);

const linkTo = (section: string, projectId: string | null) =>
  projectId ? `${section}/${projectId}` : section;

/** The section and the project live in the address, so reloading, going back and links work. */
function useLocation(): { section: string; projectId: string | null } {
  const hash = useSyncExternalStore(
    (listener) => {
      window.addEventListener('hashchange', listener);
      return () => window.removeEventListener('hashchange', listener);
    },
    () => window.location.hash,
  );
  const [section = '', projectId = ''] = hash.split('/');
  return {
    section: SECTIONS.some((known) => known.hash === section) ? section : '#tablero',
    projectId: UUID.test(projectId) ? projectId : null,
  };
}

export function Workspace() {
  const location = useLocation();
  const { section } = location;
  const projectList = useProjects();
  const projects = projectList.data;
  const project = projects?.find(({ id }) => id === location.projectId);
  // A project deleted from another place is ignored, once we know it is not there.
  const projectId = projects && !project ? null : location.projectId;
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Project | 'new' | null>(null);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [priority, setPriority] = useState<TaskPriority | null>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  // What opened a dialog gets the focus back when it closes.
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(text.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return;
      if (!searchBox.current || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      searchBox.current.focus();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  function openDialog(open: () => void) {
    opener.current = document.activeElement as HTMLElement;
    open();
  }

  function closeDialogs() {
    setCreating(false);
    setEditing(null);
    // After the dialog is gone, because the page behind it cannot take the focus.
    setTimeout(() => {
      const target = opener.current;
      (target?.isConnected ? target : document.getElementById('page-title'))?.focus();
    });
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <Brand />
        <nav className="sections" aria-label={t.sections.title}>
          {SECTIONS.map(({ hash, name, Icon }) => (
            <a
              key={hash}
              href={linkTo(hash, projectId)}
              aria-current={section === hash ? 'page' : undefined}
            >
              <Icon aria-hidden="true" />
              {t.sections[name]}
            </a>
          ))}
        </nav>
        <nav className="projects" aria-label={t.projects.title}>
          <div className="projects-heading">
            <h2>{t.projects.title}</h2>
            <button
              type="button"
              className="icon"
              title={t.projects.create}
              onClick={() => openDialog(() => setEditing('new'))}
            >
              <Plus aria-hidden="true" />
              <span className="visually-hidden">{t.projects.create}</span>
            </button>
          </div>
          <a href={section} aria-current={projectId ? undefined : 'true'}>
            <i className="dot dot-all" />
            <span>{t.projects.all}</span>
          </a>
          {projects?.map(({ id, name, color }) => (
            <a
              key={id}
              href={linkTo(section, id)}
              title={name}
              aria-current={projectId === id ? 'true' : undefined}
            >
              <i className={`dot dot-${color}`} />
              <span>{name}</span>
            </a>
          ))}
        </nav>
        <Account />
      </aside>

      <main className="content">
        <header className="toolbar">
          <h2 id="page-title" tabIndex={-1}>
            {project && <i className={`dot dot-${project.color}`} />}
            {project?.name ?? (section === '#resumen' ? t.sections.overview : t.tasks.title)}
          </h2>
          {project && (
            <button
              type="button"
              className="icon"
              title={t.projects.edit}
              onClick={() => openDialog(() => setEditing(project))}
            >
              <Pencil aria-hidden="true" />
              <span className="visually-hidden">{t.projects.edit}</span>
            </button>
          )}
          <div className="toolbar-end">
            {section !== '#resumen' && (
              <>
                <div className="search">
                  <Search aria-hidden="true" />
                  <input
                    ref={searchBox}
                    type="search"
                    aria-label={t.tasks.searchLabel}
                    placeholder={t.tasks.search}
                    maxLength={100}
                    value={text}
                    onChange={(event) => setText(event.target.value)}
                  />
                  <kbd>{isMac ? '⌘K' : 'Ctrl K'}</kbd>
                </div>
                <select
                  aria-label={t.tasks.priorityFilter}
                  value={priority ?? ''}
                  onChange={(event) => setPriority((event.target.value || null) as typeof priority)}
                >
                  <option value="">{t.tasks.anyPriority}</option>
                  {PRIORITIES.map((id) => (
                    <option key={id} value={id}>
                      {t.fields.priorities[id]}
                    </option>
                  ))}
                </select>
              </>
            )}
            <button
              type="button"
              className="primary"
              onClick={() => openDialog(() => setCreating(true))}
            >
              <Plus aria-hidden="true" />
              {t.tasks.create}
            </button>
          </div>
        </header>
        {projectList.isError && (
          <ErrorNotice onRetry={() => void projectList.refetch()}>
            {t.projects.loadFailed} {describeError(projectList.error)}
          </ErrorNotice>
        )}
        {section === '#resumen' && <Overview projectId={projectId} />}
        <TasksView
          view={section === '#resumen' ? 'none' : section === '#lista' ? 'list' : 'board'}
          filters={{ search, priority, projectId }}
          creating={creating}
          onCreatingEnd={closeDialogs}
        />
      </main>
      {editing && (
        <ProjectDialog
          project={editing === 'new' ? null : editing}
          onClose={closeDialogs}
          onSaved={({ id }) => {
            window.location.hash = linkTo(section, id);
            closeDialogs();
          }}
          onDeleted={() => {
            window.location.hash = section;
            closeDialogs();
          }}
        />
      )}
    </div>
  );
}

function Account() {
  const notify = useNotify();
  const me = useQuery({ queryKey: ['me'], queryFn: ({ signal }) => getMe(signal) });
  const signOut = useMutation({
    mutationFn: logout,
    onError: (error) => notify(`${t.session.signOutFailed} ${describeError(error)}`, true),
  });
  const email = me.data?.email;
  return (
    <div className="account">
      <ThemeSwitch />
      <LanguageSwitch />
      {email && (
        <p className="user" title={email}>
          <span className="avatar" aria-hidden="true">
            {email[0]}
          </span>
          <span className="email">{email}</span>
        </p>
      )}
      <button
        type="button"
        className="icon sign-out"
        title={t.session.signOut}
        aria-disabled={signOut.isPending}
        onClick={() => signOut.isPending || signOut.mutate()}
      >
        <LogOut aria-hidden="true" />
        <span className="visually-hidden">
          {signOut.isPending ? t.session.signingOut : t.session.signOut}
        </span>
      </button>
    </div>
  );
}
