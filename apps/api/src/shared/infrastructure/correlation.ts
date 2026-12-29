import { AsyncLocalStorage } from 'node:async_hooks';

/** Id of the HTTP request being handled, so its events can be traced back to it. */
export const correlation = new AsyncLocalStorage<string>();
