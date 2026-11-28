import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { z } from 'zod';
import { ROUTES } from './fake-papa-routes.ts';
import {
  type Answer,
  Body,
  control,
  type Fields,
  made,
  move,
  orders,
  str,
} from './fake-papa-store.ts';
import { close } from './serve.ts';

/** Where the fake listens: `PAPA_LIVE_URL` and `PAPA_TEST_URL` in vite.config.ts point here. */
const FAKE_PAPA_PORT = 29_418;

const CONTROL_URL = `http://127.0.0.1:${String(FAKE_PAPA_PORT)}/_control`;

const textOf = async (request: IncomingMessage) => {
  let text = '';

  for await (const chunk of request) text += String(chunk);

  return text;
};

/** How tests steer the fake (`papaControl`). */
const CONTROLS: Record<string, (body: Fields) => unknown> = {
  '/move': (body) => {
    const order = orders.get(str(body.id));

    if (!order) throw new Error(`no Papa order ${str(body.id)}`);

    move(order, str(body.status));
  },
  '/lose-create': () => {
    control.loseCreateAnswer = true;
  },
  '/orders': (body) =>
    [...orders.values()].filter((order) => order.reference_id === str(body.referenceId)),
  '/made': (body) => made.filter((one) => one.path === str(body.path)).map((one) => one.body),
};

const TOKEN = /^Bearer token-(.+)$/;

/** Papa's answer to a request, or a control's. */
const answerOf = (path: string, body: Fields, authorization: string | undefined): Answer => {
  const steer = path.startsWith('/_control') ? CONTROLS[path.slice('/_control'.length)] : undefined;

  if (steer) return { status: 200, body: steer(body) ?? null };

  const papaPath = path.replace(/^\/api\/v4/, '');
  const route = ROUTES[papaPath];
  const open = papaPath === '/auth/token' || papaPath === '/app/init';
  const clientId = TOKEN.exec(authorization ?? '')?.[1];

  if (!route) return { status: 404, body: { success: false, message: 'no route' } };

  if (!open && !clientId) return { status: 401, body: { success: false, message: 'unauthorized' } };

  return route(body, clientId ?? '');
};

const handle = async (request: IncomingMessage, response: ServerResponse) => {
  const path = new URL(request.url ?? '/', 'http://papa').pathname;
  const body = Body.parse(JSON.parse((await textOf(request)) || '{}'));
  const answer = answerOf(path, body, request.headers.authorization);

  response.writeHead(answer.status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(answer.body));
};

/**
 * Papa, at `/api/v4`, started once for every test file (`papa-global.ts`), so a procedure that
 * reaches Papa always gets an answer. Tests steer it through `/_control` (`papaControl`).
 */
export const startPapa = async () => {
  const server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      response.writeHead(500);
      response.end(error instanceof Error ? error.message : 'failed');
    });
  });

  await new Promise<void>((resolve) => server.listen(FAKE_PAPA_PORT, '127.0.0.1', resolve));

  return { close: () => close(server) };
};

const steer = async (path: string, body: Record<string, unknown> = {}) => {
  const response = await fetch(`${CONTROL_URL}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

  const answer: unknown = await response.json();

  return answer;
};

const Made = z.array(z.object({ id: z.string(), reference_id: z.string() }).loose());

/** Steers the shared fake Papa from a test file. */
export const papaControl = {
  /** Papa moves the order on, as a driver would. */
  move: (id: string, status: string) => steer('/move', { id, status }),
  /** The next create takes the order but answers 503, as when the answer is lost. */
  loseCreateAnswer: () => steer('/lose-create'),
  /** The Papa orders made for an erxes order. */
  ordersFor: async (referenceId: string) => Made.parse(await steer('/orders', { referenceId })),
  /** What erxes sent Papa to `path` (`/staff/create`, `/address/create`), oldest first. */
  sentTo: async (path: string) => z.array(Body).parse(await steer('/made', { path })),
};
