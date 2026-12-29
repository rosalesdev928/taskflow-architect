/** Status of an ApiError when there was no usable answer: no network, timeout or proxy error. */
export const UNREACHABLE = 0;

const TIMEOUT_MS = 15_000;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly errors: string[] = [],
    readonly retryAfterSeconds: number | null = null,
    readonly requestId: string | null = null,
  ) {
    super(`API error ${status}`);
    this.name = 'ApiError';
  }
}

export const hasStatus = (error: unknown, status: number): boolean =>
  error instanceof ApiError && error.status === status;

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

/** Sends one request. Every failure except an abort by the caller is an ApiError. */
export async function send<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, headers, signal } = options;
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  try {
    const response = await fetch(`/api/v1${path}`, {
      method,
      headers:
        body === undefined ? { ...headers } : { ...headers, 'content-type': 'application/json' },
      body: body === undefined ? null : JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) throw await toApiError(response);
    return (response.status === 204 ? undefined : await response.json()) as T;
  } catch (error) {
    if (error instanceof ApiError || signal?.aborted) throw error;
    throw new ApiError(UNREACHABLE);
  }
}

async function toApiError(response: Response): Promise<ApiError> {
  // Gateway errors: the proxy is up, but the API is not.
  if (response.status >= 502 && response.status <= 504) return new ApiError(UNREACHABLE);
  // The API always answers with a problem document; anything else comes from a proxy.
  if (!response.headers.get('content-type')?.includes('application/problem+json')) {
    return new ApiError(response.status >= 500 ? UNREACHABLE : response.status);
  }
  const problem: { errors?: string[]; requestId?: string } = await response.json();
  const retryAfter = Number(response.headers.get('retry-after'));
  return new ApiError(
    response.status,
    problem.errors,
    retryAfter > 0 ? retryAfter : null,
    problem.requestId,
  );
}
