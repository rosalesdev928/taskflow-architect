import { useSyncExternalStore } from 'react';
import { ApiError, hasStatus, type RequestOptions, send, UNREACHABLE } from './http';

export type Session =
  | { status: 'restoring' }
  | { status: 'unavailable'; error: unknown }
  | { status: 'signedOut'; expired: boolean }
  | { status: 'signedIn'; userId: string };

// Not a credential: it tells whether there is a session to restore, and its
// changes let the other tabs know that the user logged in or out.
const USER_KEY = 'taskflow.user';

const REFRESH_ATTEMPTS = 5;
const REFRESH_RETRY_MS = 200;

let session: Session = { status: 'restoring' };
let accessToken: string | null = null;
let refreshing: Promise<void> | null = null;
const listeners = new Set<() => void>();

export function useSession(): Session {
  return useSyncExternalStore(subscribe, () => session);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setSession(next: Session): void {
  session = next;
  for (const listener of listeners) listener();
}

const currentUser = (): string | null => (session.status === 'signedIn' ? session.userId : null);

/** Call once, when the page loads. */
export function startSession(): void {
  window.addEventListener('storage', ({ key, newValue }) => {
    if (key !== USER_KEY || newValue === currentUser()) return;
    if (newValue === null) endSession(true);
    else void restoreSession();
  });
  if (localStorage.getItem(USER_KEY) === null) endSession(false);
  else void restoreSession();
}

export async function restoreSession(): Promise<void> {
  accessToken = null;
  setSession({ status: 'restoring' });
  try {
    await refresh();
  } catch (error) {
    if (session.status === 'restoring') setSession({ status: 'unavailable', error });
  }
}

export function login(email: string, password: string): Promise<void> {
  return withCookieLock(async () => {
    openSession(await send('/auth/login', { method: 'POST', body: { email, password } }));
  });
}

export function register(email: string, password: string): Promise<void> {
  return send('/auth/register', { method: 'POST', body: { email, password } });
}

/** Fails without a connection: the cookie would survive and reopen the session. */
export function logout(): Promise<void> {
  return withCookieLock(async () => {
    await send('/auth/logout', { method: 'POST' });
    endSession(false);
  });
}

/** Sends a request as the current user, renewing the access token once if it was rejected. */
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const user = currentUser();
  const token = accessToken;
  if (!user || !token) throw new ApiError(401);
  try {
    return await sendAs<T>(token, path, options);
  } catch (error) {
    if (!hasStatus(error, 401)) throw error;
    // Another request may have renewed the token while this one was in flight.
    if (accessToken === token) await refresh();
    // The cookie may now belong to someone else; never repeat the request as them.
    if (!accessToken || currentUser() !== user) throw error;
  }
  try {
    return await sendAs<T>(accessToken, path, options);
  } catch (error) {
    if (hasStatus(error, 401)) endSession(true);
    throw error;
  }
}

function sendAs<T>(token: string, path: string, options: RequestOptions): Promise<T> {
  const headers = { ...options.headers, authorization: `Bearer ${token}` };
  return send<T>(path, { ...options, headers });
}

/** Concurrent callers share one refresh, because each token can be used only once. */
function refresh(): Promise<void> {
  refreshing ??= withCookieLock(rotateToken).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function rotateToken(): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      openSession(await send('/auth/refresh', { method: 'POST' }));
      return;
    } catch (error) {
      if (hasStatus(error, 401)) endSession(true);
      // 409: another request has just rotated the cookie and the new one is about to arrive.
      if (!hasStatus(error, 409)) throw error;
      // Whoever made the request would take that 409 for a conflict of its own.
      if (attempt === REFRESH_ATTEMPTS) throw new ApiError(UNREACHABLE);
      await new Promise((resolve) => setTimeout(resolve, REFRESH_RETRY_MS * attempt));
    }
  }
}

/** The refresh cookie is shared by every tab, so only one of them may change it at a time. */
function withCookieLock(change: () => Promise<void>): Promise<void> {
  return navigator.locks.request('taskflow.refresh-cookie', change);
}

function openSession(tokens: { accessToken: string }): void {
  const userId = readUserId(tokens.accessToken);
  accessToken = tokens.accessToken;
  localStorage.setItem(USER_KEY, userId);
  if (currentUser() !== userId) setSession({ status: 'signedIn', userId });
}

function endSession(expired: boolean): void {
  accessToken = null;
  localStorage.removeItem(USER_KEY);
  if (session.status !== 'signedOut') setSession({ status: 'signedOut', expired });
}

/** Reads the token without verifying it: only the API decides whether it is valid. */
function readUserId(token: string): string {
  const payload = token.split('.')[1] ?? '';
  return JSON.parse(atob(payload.replaceAll('-', '+').replaceAll('_', '/'))).sub;
}
