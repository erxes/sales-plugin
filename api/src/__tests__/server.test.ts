import { PLUGIN_SESSION_SCHEME } from '@erxes/core-contract';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { config } from '#/config.ts';
import { createApp } from '#/server.ts';

/** The parts of the OpenAPI document these tests read. */
const OpenApiDoc = z.object({
  info: z.object({ title: z.string() }),
  servers: z.array(z.object({ url: z.string() })),
  paths: z.record(z.string(), z.unknown()),
  security: z.array(z.record(z.string(), z.array(z.string()))),
});

let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;

beforeAll(async () => {
  await new Promise<void>((resolve) => {
    server = createApp().listen(0, () => resolve());
  });

  const address = server.address();

  if (!address || typeof address === 'string') throw new Error('not listening on a port');

  base = `http://127.0.0.1:${address.port}`;
});

afterAll(() => {
  server.close();
});

describe('server', () => {
  it('answers health checks', async () => {
    expect((await fetch(`${base}/health`)).status).toBe(200);
  });

  it('refuses procedures without a valid session token', async () => {
    const url = `${base}/api/rpc/boards/list`;

    expect((await fetch(url, { method: 'POST' })).status).toBe(401);
    expect(
      (await fetch(url, { method: 'POST', headers: { authorization: 'Bearer forged' } })).status,
    ).toBe(401);
  });

  it('documents its procedures for members, readable from any origin', async () => {
    const response = await fetch(`${base}/api/openapi/member.json`, {
      headers: { origin: 'https://acme.example.com' },
    });

    const doc = OpenApiDoc.parse(await response.json());

    expect(response.headers.get('access-control-allow-origin')).toBe('https://acme.example.com');
    expect(doc.info.title).toBe('Sales');
    expect(doc.servers).toEqual([{ url: `${config.publicUrl}/api` }]);
    expect(Object.keys(doc.paths)).toContain('/v1/boards/list');
    expect(doc.security).toEqual([{ [PLUGIN_SESSION_SCHEME]: [] }]);
  });

  it('serves no document at the old address', async () => {
    expect((await fetch(`${base}/api/openapi.json`)).status).toBe(404);
  });

  it('refuses REST calls without a valid session token', async () => {
    const url = `${base}/api/v1/boards/list`;

    expect((await fetch(url, { method: 'POST' })).status).toBe(401);
    expect(
      (await fetch(url, { method: 'POST', headers: { authorization: 'Bearer forged' } })).status,
    ).toBe(401);
  });

  it('lets web call it from the browser', async () => {
    const response = await fetch(`${base}/api/rpc/boards/list`, {
      method: 'OPTIONS',
      headers: {
        origin: config.coreUiOrigin,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'authorization,content-type',
      },
    });

    expect(response.headers.get('access-control-allow-origin')).toBe(config.coreUiOrigin);
    expect(response.headers.get('access-control-allow-headers')).toContain('authorization');
  });
});
