import { renderHook, waitFor } from '@testing-library/react';
import { expect, test } from 'vitest';
import { fakeApi, json, networkFailure, openTab, problem, rememberUser, session } from './helpers';

type Tab = Awaited<ReturnType<typeof openTab>>;

const stateOf = (tab: Tab) => renderHook(() => tab.useSession()).result;

async function signedInTab(): Promise<Tab> {
  rememberUser('ana');
  const tab = await openTab();
  const state = stateOf(tab);
  await waitFor(() => expect(state.current.status).toBe('signedIn'));
  return tab;
}

/** Rejects the first token that it sees, as if it had just expired. */
function expireFirstToken(api: ReturnType<typeof fakeApi>) {
  let expired: string | null = null;
  api.on('GET /tasks', ({ headers }) => {
    const sent = headers.get('authorization');
    expired ??= sent;
    return sent === expired ? problem(401) : json('ok');
  });
}

test('concurrent requests with an expired token share one refresh', async () => {
  const api = fakeApi();
  const tab = await signedInTab();
  expireFirstToken(api);

  const results = await Promise.all([1, 2, 3].map(() => tab.request('/tasks')));

  expect(results).toEqual(['ok', 'ok', 'ok']);
  expect(api.to('POST /auth/refresh')).toHaveLength(2); // page load + one renewal
});

test('a late 401 uses the token that another request already renewed', async () => {
  const api = fakeApi();
  const tab = await signedInTab();
  expireFirstToken(api);
  let answerLate = (_response: Response) => {};
  let attempts = 0;
  api.on('GET /slow', () =>
    ++attempts === 1
      ? new Promise<Response>((resolve) => {
          answerLate = resolve;
        })
      : json('ok'),
  );

  const late = tab.request('/slow');
  await tab.request('/tasks');
  answerLate(problem(401));

  expect(await late).toBe('ok');
  expect(api.to('POST /auth/refresh')).toHaveLength(2);
});

test('two tabs never refresh at the same time', async () => {
  const api = fakeApi();
  let active = 0;
  let mostActive = 0;
  api.on('POST /auth/refresh', async () => {
    mostActive = Math.max(mostActive, ++active);
    await new Promise((resolve) => setTimeout(resolve, 10));
    active--;
    return json(session('ana'));
  });

  rememberUser('ana');
  const tabs = [await openTab(), await openTab()].map(stateOf);
  for (const tab of tabs) await waitFor(() => expect(tab.current.status).toBe('signedIn'));

  expect(api.to('POST /auth/refresh')).toHaveLength(2);
  expect(mostActive).toBe(1);
});

test('retries a refresh that lost the race against another request', async () => {
  const api = fakeApi();
  rememberUser('ana');
  let attempts = 0;
  api.on('POST /auth/refresh', () => (++attempts < 3 ? problem(409) : json(session('ana'))));

  const state = stateOf(await openTab());

  await waitFor(() => expect(state.current.status).toBe('signedIn'), { timeout: 2000 });
  expect(attempts).toBe(3);
});

test('gives up after several conflicts without ending the session', async () => {
  const api = fakeApi();
  rememberUser('ana');
  api.on('POST /auth/refresh', () => problem(409));

  const state = stateOf(await openTab());

  await waitFor(() => expect(state.current.status).toBe('unavailable'), { timeout: 4000 });
  expect(api.to('POST /auth/refresh')).toHaveLength(5);
  // Not the 409: whoever made the request would take it for a conflict of its own.
  expect(state.current).toMatchObject({ error: { status: 0 } });
});

test('a rejected refresh ends the session', async () => {
  const api = fakeApi();
  const tab = await signedInTab();
  const state = stateOf(tab);
  api.on('GET /tasks', () => problem(401));
  api.on('POST /auth/refresh', () => problem(401));

  await expect(tab.request('/tasks')).rejects.toMatchObject({ status: 401 });

  await waitFor(() => expect(state.current).toEqual({ status: 'signedOut', expired: true }));
});

test('a network failure during a refresh keeps the session', async () => {
  const api = fakeApi();
  const tab = await signedInTab();
  const state = stateOf(tab);
  expireFirstToken(api);
  api.on('POST /auth/refresh', networkFailure);

  await expect(tab.request('/tasks')).rejects.toMatchObject({ status: 0 });
  expect(state.current.status).toBe('signedIn');

  api.on('POST /auth/refresh', () => json(session('ana')));
  expect(await tab.request('/tasks')).toBe('ok');
});

test('does not repeat a request as another user who logged in from a different tab', async () => {
  const api = fakeApi();
  const tab = await signedInTab();
  const state = stateOf(tab);
  api.on('POST /tasks', () => problem(401));
  api.on('POST /auth/refresh', () => json(session('luis')));

  await expect(tab.request('/tasks', { method: 'POST' })).rejects.toMatchObject({ status: 401 });

  expect(api.to('POST /tasks')).toHaveLength(1);
  await waitFor(() => expect(state.current).toEqual({ status: 'signedIn', userId: 'luis' }));
});

test('follows a logout made in another tab', async () => {
  fakeApi();
  const state = stateOf(await signedInTab());

  window.dispatchEvent(new StorageEvent('storage', { key: 'taskflow.user', newValue: null }));

  await waitFor(() => expect(state.current.status).toBe('signedOut'));
});

test('does not ask for a session on the first visit', async () => {
  const api = fakeApi();

  const state = stateOf(await openTab());

  expect(state.current).toEqual({ status: 'signedOut', expired: false });
  expect(api.to('POST /auth/refresh')).toHaveLength(0);
});

test('a logout that did not reach the API keeps the session', async () => {
  const api = fakeApi();
  const tab = await signedInTab();
  const state = stateOf(tab);
  api.on('POST /auth/logout', networkFailure);

  await expect(tab.logout()).rejects.toMatchObject({ status: 0 });

  expect(state.current.status).toBe('signedIn');
});
