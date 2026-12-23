import { ForbiddenException, InternalServerErrorException } from '@nestjs/common';
import { errorResponseSchema } from '@freshfactory/contracts';
import { describe, expect, it } from 'vitest';
import { toErrorResponse } from './to-error-response.js';
import { ValidationError } from './zod-validation.pipe.js';

describe('toErrorResponse', () => {
  it('keeps validation details', () => {
    const details = [{ path: 'phone', message: 'Required' }];
    const { status, body } = toErrorResponse(new ValidationError(details), 'r1');
    expect(status).toBe(422);
    expect(body.error).toMatchObject({ code: 'VALIDATION_FAILED', details, requestId: 'r1' });
  });

  it('maps known HTTP errors', () => {
    const { status, body } = toErrorResponse(new ForbiddenException('No access'), 'r2');
    expect(status).toBe(403);
    expect(body.error).toMatchObject({ code: 'FORBIDDEN', message: 'No access' });
  });

  it.each([new Error('password=hunter2'), new InternalServerErrorException('hunter2')])(
    'hides internal details for %s',
    (exception) => {
      const { status, body } = toErrorResponse(exception, 'r3');
      expect(status).toBe(500);
      expect(errorResponseSchema.parse(body)).toEqual(body);
      expect(JSON.stringify(body)).not.toContain('hunter2');
    },
  );
});
