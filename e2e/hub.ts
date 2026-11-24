import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { APIRequestContext } from '@playwright/test';
import { z } from 'zod';
import { expect } from './fixtures.ts';

// A real POS hub (pos/server) for a spec: its own process and database, syncing with the stack's
// sales API as a shop's hub does. A spec calls it as the till's pages do, over `/rpc`.

/** A port nothing listens on. */
const freePort = () =>
  new Promise<number>((done, fail) => {
    const server = createServer();

    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();

      server.close(() => {
        if (address && typeof address === 'object') done(address.port);
        else fail(new Error('No free port'));
      });
    });
  });

const Answer = z.object({ json: z.unknown().optional() });

/**
 * Starts a hub that syncs with the sales API at `salesURL`. `call('covers/confirm', { id },
 * token)` asks it as a till does and gives its answer, parsed with `schema`; `refused` gives
 * the status it refuses with. `stop` ends the hub and deletes its data.
 */
export const startHub = async (request: APIRequestContext, salesURL: string) => {
  const port = await freePort();
  const data = mkdtempSync(join(tmpdir(), 'sales-e2e-hub-'));
  const url = `http://127.0.0.1:${String(port)}`;

  // Only what the hub's config reads: nothing of the runner's environment reaches it.
  const hub = spawn(process.execPath, ['src/main.ts'], {
    cwd: resolve(import.meta.dirname, '../pos/server'),
    env: {
      PORT: String(port),
      SALES_URL: salesURL,
      DATA_URL: `file:${join(data, 'hub.db')}`,
      LOG_LEVEL: 'warn',
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  });

  const post = (path: string, input: unknown, token?: string) =>
    request.post(`${url}/rpc/${path}`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
      data: { json: input },
      failOnStatusCode: false,
    });

  const call = async <T extends z.ZodType>(
    path: string,
    schema: T,
    input: unknown = {},
    token?: string,
  ): Promise<z.infer<T>> => {
    const response = await post(path, input, token);
    const text = await response.text();

    expect(response.ok(), `${path} answered ${String(response.status())}: ${text}`).toBe(true);

    return schema.parse(Answer.parse(JSON.parse(text)).json);
  };

  const refused = async (path: string, input: unknown, token?: string) =>
    (await post(path, input, token)).status();

  await expect
    .poll(() => refused('configs/list', {}).catch(() => 0), { timeout: 30_000 })
    .toBe(200);

  return {
    call,
    refused,
    stop: () => {
      hub.kill();
      rmSync(data, { recursive: true, force: true });
    },
  };
};
