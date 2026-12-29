import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import type { Report, Task } from '../src/api';

export interface ApiCall {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Headers;
  // biome-ignore lint/suspicious/noExplicitAny: each test knows the body that it expects.
  body: any;
}

type Handler = (call: ApiCall) => Response | Promise<Response>;

/** Fakes the API at the network boundary. Later handlers replace earlier ones. */
export function fakeApi() {
  const calls: ApiCall[] = [];
  const handlers: Record<string, Handler> = {
    'POST /auth/refresh': () => json(session('ana')),
    'GET /tasks': () => json({ items: [], nextCursor: null }),
  };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const { pathname, searchParams } = new URL(url, 'http://localhost');
    const call: ApiCall = {
      method: init.method ?? 'GET',
      path: pathname.replace('/api/v1', ''),
      query: searchParams,
      headers: new Headers(init.headers),
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(call);
    const handler = handlers[`${call.method} ${call.path}`];
    if (!handler) throw new Error(`Unexpected request: ${call.method} ${call.path}`);
    return handler(call);
  });
  return {
    on: (route: string, handler: Handler) => {
      handlers[route] = handler;
    },
    to: (route: string) => calls.filter(({ method, path }) => `${method} ${path}` === route),
  };
}

export const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

export const problem = (
  status: number,
  extra: { errors?: string[]; requestId?: string } = {},
  headers: Record<string, string> = {},
): Response =>
  new Response(JSON.stringify({ title: 'Error', status, ...extra }), {
    status,
    headers: { 'content-type': 'application/problem+json', ...headers },
  });

export const networkFailure = (): never => {
  throw new TypeError('Failed to fetch');
};

let issued = 0;
/** What login and refresh return. Every token is different, as in the API. */
export function session(userId: string) {
  const payload = btoa(JSON.stringify({ sub: userId, jti: ++issued }));
  return { accessToken: `header.${payload}.signature`, expiresIn: 900 };
}

export const task = (changes: Partial<Task> = {}): Task => ({
  id: 'task-1',
  title: 'Preparar informe',
  description: '',
  status: 'pending',
  version: 1,
  createdAt: '2026-12-01T15:00:00.000Z',
  updatedAt: '2026-12-01T15:00:00.000Z',
  completedAt: null,
  ...changes,
});

export const report = (changes: Partial<Report> = {}): Report => ({
  id: 'report-1',
  status: 'pending',
  requestedAt: '2026-12-01T15:00:00.000Z',
  generatedAt: null,
  metrics: null,
  ...changes,
});

export const rememberUser = (userId: string) => localStorage.setItem('taskflow.user', userId);

/** The session lives in module state, so each import after a reset is like a new tab. */
export async function openTab() {
  vi.resetModules();
  const sessionModule = await import('../src/session');
  sessionModule.startSession();
  return sessionModule;
}

export async function openApp() {
  const tab = await openTab();
  const { App } = await import('../src/App');
  render(<App />);
  return tab;
}

/** jsdom has no Web Locks. This one queues, as an exclusive lock does. */
function fakeLocks() {
  let last: Promise<unknown> = Promise.resolve();
  return {
    request: (_name: string, callback: () => Promise<unknown>) => {
      const result = last.then(callback);
      last = result.catch(() => {});
      return result;
    },
  };
}

// jsdom does not implement it.
HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};

beforeEach(() => {
  // One request per page of tasks. The tests of the board choose the other view.
  localStorage.setItem('taskflow.view', 'list');
  Object.defineProperty(navigator, 'locks', { value: fakeLocks(), configurable: true });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
