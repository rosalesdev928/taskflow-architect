import { QueryClient, QueryClientProvider, useMutation } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { AuthScreen } from './auth/AuthScreen';
import { describeError } from './format';
import { ApiError, UNREACHABLE } from './http';
import { ReportPanel } from './reports/ReportPanel';
import { logout, restoreSession, useSession } from './session';
import { TasksPanel } from './tasks/TasksPanel';
import { ErrorNotice } from './ui';

export function App() {
  const session = useSession();
  // The key gives each user a new cache, so nobody can see the data of the previous one.
  return (
    <DataProvider key={session.status === 'signedIn' ? session.userId : 'guest'}>
      {session.status === 'signedIn' && <Workspace />}
      {session.status === 'signedOut' && <AuthScreen expired={session.expired} />}
      {session.status === 'restoring' && (
        <main className="centered">
          <p role="status">Abriendo tu sesión…</p>
        </main>
      )}
      {session.status === 'unavailable' && (
        <main className="centered">
          <h1>TaskFlow</h1>
          <ErrorNotice onRetry={() => void restoreSession()}>
            {describeError(session.error)} Tu sesión sigue abierta.
          </ErrorNotice>
        </main>
      )}
    </DataProvider>
  );
}

function DataProvider({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          // "always": without a connection, fail with a message instead of waiting in silence.
          queries: { networkMode: 'always', retry: shouldRetry },
          mutations: { networkMode: 'always' },
        },
      }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const shouldRetry = (failures: number, error: Error): boolean =>
  failures < 2 &&
  error instanceof ApiError &&
  (error.status === UNREACHABLE || error.status >= 500);

function Workspace() {
  const signOut = useMutation({ mutationFn: logout });
  return (
    <>
      <header className="topbar">
        <h1>TaskFlow</h1>
        <button
          type="button"
          aria-disabled={signOut.isPending}
          onClick={() => signOut.isPending || signOut.mutate()}
        >
          {signOut.isPending ? 'Cerrando sesión…' : 'Cerrar sesión'}
        </button>
      </header>
      <main className="workspace">
        {signOut.isError && (
          <ErrorNotice>No pudimos cerrar tu sesión. {describeError(signOut.error)}</ErrorNotice>
        )}
        <ReportPanel />
        <TasksPanel />
      </main>
    </>
  );
}
