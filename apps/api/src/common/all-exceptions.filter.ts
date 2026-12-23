import { Catch, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { Request, Response } from 'express';
import { toErrorResponse } from './to-error-response.js';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const { status, body } = toErrorResponse(exception, String(request.id));

    if (status >= 500) request.log.error({ err: exception }, 'Request failed');
    if (response.headersSent) {
      response.end();
      return;
    }
    response.status(status).json(body);
  }
}
