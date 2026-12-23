import { errorResponseSchema, type ErrorCode, type ErrorDetail } from '@freshfactory/contracts';
import type { z } from 'zod';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: ErrorCode | 'UNKNOWN',
    readonly details: ErrorDetail[] = [],
    readonly requestId?: string,
  ) {
    super(message);
  }
}

/** Calls the API through the web app's own address. */
async function call(method: string, path: string, body?: unknown, signal?: AbortSignal) {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      signal,
      ...(body instanceof FormData
        ? { body }
        : method !== 'GET' && {
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body ?? {}),
          }),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError('Could not connect. Check your internet and try again.', 0, 'UNKNOWN');
  }
  // A proxy or sleeping server can answer with HTML, so the body may not be JSON.
  const result: unknown = await response.json().catch(() => undefined);
  if (response.ok) return result;

  const parsed = errorResponseSchema.safeParse(result);
  if (!parsed.success) {
    throw new ApiError('The server could not be reached.', response.status, 'UNKNOWN');
  }
  const { message, code, details, requestId } = parsed.data.error;
  throw new ApiError(message, response.status, code, details, requestId);
}

export async function apiGet<T extends z.ZodType>(
  path: string,
  schema: T,
  signal?: AbortSignal,
): Promise<z.infer<T>> {
  return schema.parse(await call('GET', path, undefined, signal));
}

export async function apiSend(
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<unknown> {
  return call(method, path, body);
}

/** Returns null instead of failing when nobody is signed in. */
export async function getSignedIn<T extends z.ZodType>(
  path: string,
  schema: T,
  signal?: AbortSignal,
): Promise<z.infer<T> | null> {
  try {
    return await apiGet(path, schema, signal);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}
