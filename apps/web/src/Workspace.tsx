import { useMutation, useQuery } from '@tanstack/react-query';
import { ChartColumn, Kanban, List, LogOut, Plus, Search } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getMe, type TaskPriority } from './api';
import { describeError } from './format';
import { useNotify } from './notify';
import { Overview } from './overview/Overview';
import { logout } from './session';
import { PRIORITIES } from './tasks/labels';
import { TasksView } from './tasks/TasksView';
import { ThemeSwitch } from './theme';
import { Brand } from './ui';

const SECTIONS = [
  { hash: '#tablero', label: 'Tablero', Icon: Kanban },
  { hash: '#lista', label: 'Lista', Icon: List },
  { hash: '#resumen', label: 'Resumen', Icon: ChartColumn },
];
const SEARCH_DELAY_MS = 250;
const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);

/** The section lives in the address, so reloading, going back and links work. */
function useSection(): string {
  const hash = useSyncExternalStore(
    (listener) => {
      window.addEventListener('hashchange', listener);
      return () => window.removeEventListener('hashchange', listener);
    },
    () => window.location.hash,
  );
  return SECTIONS.some((section) => section.hash === hash) ? hash : '#tablero';
}

export function Workspace() {
  const section = useSection();
  const [creating, setCreating] = useState(false);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [priority, setPriority] = useState<TaskPriority | null>(null);
  const newTask = useRef<HTMLButtonElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);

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

  return (
    <div className="shell">
      <aside className="sidebar">
        <Brand />
        <nav aria-label="Secciones">
          {SECTIONS.map(({ hash, label, Icon }) => (
            <a key={hash} href={hash} aria-current={section === hash ? 'page' : undefined}>
              <Icon aria-hidden="true" />
              {label}
            </a>
          ))}
        </nav>
        <Account />
      </aside>

      <main className="content">
        <header className="toolbar">
          {section !== '#resumen' && (
            <>
              <div className="search">
                <Search aria-hidden="true" />
                <input
                  ref={searchBox}
                  type="search"
                  aria-label="Buscar tareas"
                  placeholder="Buscar por texto o etiqueta"
                  maxLength={100}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                />
                <kbd>{isMac ? '⌘ K' : 'Ctrl K'}</kbd>
              </div>
              <select
                aria-label="Filtrar por prioridad"
                value={priority ?? ''}
                onChange={(event) => setPriority((event.target.value || null) as typeof priority)}
              >
                <option value="">Toda prioridad</option>
                {PRIORITIES.map(({ id, label }) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </>
          )}
          <button
            ref={newTask}
            type="button"
            className="primary new-task"
            onClick={() => setCreating(true)}
          >
            <Plus aria-hidden="true" />
            Nueva tarea
          </button>
        </header>
        {section === '#resumen' && <Overview />}
        <TasksView
          view={section === '#resumen' ? 'none' : section === '#lista' ? 'list' : 'board'}
          filters={{ search, priority }}
          creating={creating}
          onCreatingEnd={() => {
            setCreating(false);
            // After the dialog is gone, because the page behind it cannot take the focus.
            setTimeout(() => newTask.current?.focus());
          }}
        />
      </main>
    </div>
  );
}

function Account() {
  const notify = useNotify();
  const me = useQuery({ queryKey: ['me'], queryFn: ({ signal }) => getMe(signal) });
  const signOut = useMutation({
    mutationFn: logout,
    onError: (error) => notify(`No pudimos cerrar tu sesión. ${describeError(error)}`, true),
  });
  const email = me.data?.email;
  return (
    <div className="account">
      <ThemeSwitch />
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
        className="quiet sign-out"
        aria-disabled={signOut.isPending}
        onClick={() => signOut.isPending || signOut.mutate()}
      >
        <LogOut aria-hidden="true" />
        <span>{signOut.isPending ? 'Cerrando sesión…' : 'Cerrar sesión'}</span>
      </button>
    </div>
  );
}
