import type { NestExpressApplication } from '@nestjs/platform-express';
import { errorResponseSchema } from '@freshfactory/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseEnv } from '../src/config/env.js';
import { createApp } from '../src/create-app.js';
import { TEST_DATABASE_URL } from './test-database.js';

async function start(databaseUrl: string): Promise<NestExpressApplication> {
  const app = await createApp(
    parseEnv({ NODE_ENV: 'test', LOG_LEVEL: 'silent', DATABASE_URL: databaseUrl }),
  );
  return app.init();
}

describe('with a working database', () => {
  let app: NestExpressApplication;
  beforeAll(async () => {
    app = await start(TEST_DATABASE_URL);
  });
  afterAll(() => app.close());

  it('reports live and ready', async () => {
    await request(app.getHttpServer()).get('/api/v1/health/live').expect(200, { status: 'ok' });
    await request(app.getHttpServer())
      .get('/api/v1/health/ready')
      .expect(200, { status: 'ok', database: 'ok' });
  });

  it('uses the shared error format with a matching request ID', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/missing').expect(404);
    const { error } = errorResponseSchema.parse(response.body);
    expect(error.code).toBe('NOT_FOUND');
    expect(error.requestId).toBe(response.headers['x-request-id']);
  });

  it('serves API docs', async () => {
    const response = await request(app.getHttpServer()).get('/api/docs-json').expect(200);
    expect(response.body.paths).toHaveProperty('/api/v1/health/ready');
  });
});

describe('with the database down', () => {
  let app: NestExpressApplication;
  beforeAll(async () => {
    app = await start('postgresql://nobody:secret@127.0.0.1:1/none');
  });
  afterAll(() => app.close());

  it('stays live but is not ready, without leaking connection details', async () => {
    await request(app.getHttpServer()).get('/api/v1/health/live').expect(200);
    const response = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(503);
    expect(errorResponseSchema.parse(response.body).error.code).toBe('SERVICE_UNAVAILABLE');
    expect(response.text).not.toContain('127.0.0.1');
  });
});
