import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { Actor } from '../staff/staff.service.js';

/** The signed-in staff member making a change, with the request ID for the audit log. */
export const FromActor = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Actor => {
    const request = context.switchToHttp().getRequest<Request>();
    if (!request.staff) throw new Error('Route uses the acting staff member without requiring one');
    return { id: request.staff.id, requestId: String(request.id) };
  },
);
