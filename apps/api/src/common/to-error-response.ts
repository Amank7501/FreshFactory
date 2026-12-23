import { HttpException } from '@nestjs/common';
import type { ErrorCode, ErrorResponse } from '@freshfactory/contracts';
import { ValidationError } from './zod-validation.pipe.js';

const codesByStatus: Record<number, ErrorCode> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  410: 'GONE',
  422: 'VALIDATION_FAILED',
  429: 'RATE_LIMITED',
  503: 'SERVICE_UNAVAILABLE',
};

export function toErrorResponse(
  exception: unknown,
  requestId: string,
): { status: number; body: ErrorResponse } {
  if (exception instanceof ValidationError) {
    const { message, details } = exception;
    return {
      status: 422,
      body: { error: { code: 'VALIDATION_FAILED', message, details, requestId } },
    };
  }

  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const code = codesByStatus[status] ?? (status < 500 ? 'BAD_REQUEST' : 'INTERNAL_ERROR');
    if (code !== 'INTERNAL_ERROR') {
      return {
        status,
        body: { error: { code, message: exception.message, details: [], requestId } },
      };
    }
  }

  // Unexpected failures stay generic; the full error is only written to the log.
  return {
    status: 500,
    body: {
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Something went wrong. Please try again.',
        details: [],
        requestId,
      },
    },
  };
}
