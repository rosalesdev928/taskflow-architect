import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { AuthScreen } from './auth/AuthScreen';
import { describeError } from './format';
import { ApiError, UNREACHABLE } from './http';
import { t, useLanguage } from './i18n';
import { Notifications } from './notify';
import { restoreSession, useSession } from './session';
import { Brand, ErrorNotice } from './ui';
import { Workspace } from './Workspace';

export function App() {
  const session = useSession();
  useLanguage();
  // The key gives each user a new cache, so nobody can see the data of the previous one.
  return (
    <DataProvider key={session.status === 'signedIn' ? session.userId : 'guest'}>
      {session.status === 'signedIn' && (
        <Notifications>
          <Workspace />
        </Notifications>
      )}
      {session.status === 'signedOut' && <AuthScreen expired={session.expired} />}
      {session.status === 'restoring' && (
        <main className="centered">
          <p role="status">{t.session.opening}</p>
        </main>
      )}
      {session.status === 'unavailable' && (
        <main className="centered">
          <Brand />
          <ErrorNotice onRetry={() => void restoreSession()}>
            {describeError(session.error)} {t.session.stillOpen}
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
