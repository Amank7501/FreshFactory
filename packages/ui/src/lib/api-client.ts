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

/** Calls the API through the web app's own address and checks the response shape. */
export async function apiGet<T extends z.ZodType>(
  path: string,
  schema: T,
  signal?: AbortSignal,
): Promise<z.infer<T>> {
  const response = await fetch(`/api/v1${path}`, { signal });
  // A proxy or sleeping server can answer with HTML, so the body may not be JSON.
  const body: unknown = await response.json().catch(() => undefined);

  if (!response.ok) {
    const parsed = errorResponseSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError('The server could not be reached.', response.status, 'UNKNOWN');
    }
    const { message, code, details, requestId } = parsed.data.error;
    throw new ApiError(message, response.status, code, details, requestId);
  }
  return schema.parse(body);
}
