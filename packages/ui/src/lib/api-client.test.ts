import { livenessSchema } from '@freshfactory/contracts';
import { afterEach, expect, it, vi } from 'vitest';
import { apiGet } from './api-client.js';

afterEach(() => vi.unstubAllGlobals());
const respond = (body: string, status: number) =>
  vi.stubGlobal('fetch', async () => new Response(body, { status }));

it('returns a valid response', async () => {
  respond('{"status":"ok"}', 200);
  await expect(apiGet('/health/live', livenessSchema)).resolves.toEqual({ status: 'ok' });
});

it('rejects a response with the wrong shape', async () => {
  respond('{"status":"surprise"}', 200);
  await expect(apiGet('/health/live', livenessSchema)).rejects.toThrow();
});

it('exposes the API error code and request ID', async () => {
  const error = { code: 'CONFLICT', message: 'Slot is full', details: [], requestId: 'r1' };
  respond(JSON.stringify({ error }), 409);
  await expect(apiGet('/x', livenessSchema)).rejects.toMatchObject({
    code: 'CONFLICT',
    status: 409,
    requestId: 'r1',
  });
});

it('handles an HTML error page from a proxy', async () => {
  respond('<h1>Bad gateway</h1>', 502);
  await expect(apiGet('/x', livenessSchema)).rejects.toMatchObject({ code: 'UNKNOWN' });
});
