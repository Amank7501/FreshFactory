import { randomUUID } from 'node:crypto';
import { ConsoleLogger } from '@nestjs/common';
import { pino } from 'pino';
import { pinoHttp } from 'pino-http';
import type { Env } from '../config/env.js';

export function createLogger(level: Env['LOG_LEVEL']) {
  return pino({ level });
}

/** One structured line per request. Headers, query strings and bodies are never logged. */
export function createRequestLogger(logger: ReturnType<typeof createLogger>) {
  return pinoHttp({
    logger,
    genReqId: (_req, res) => {
      const id = randomUUID();
      res.setHeader('x-request-id', id);
      return id;
    },
    serializers: {
      req: (req: { id: string; method: string; url: string }) => ({
        id: req.id,
        method: req.method,
        path: req.url.split('?')[0],
      }),
      res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
    },
  });
}

export function createNestLogger(env: Env) {
  return new ConsoleLogger({
    json: env.NODE_ENV === 'production',
    logLevels: env.LOG_LEVEL === 'silent' ? [] : ['fatal', 'error', 'warn', 'log'],
  });
}
