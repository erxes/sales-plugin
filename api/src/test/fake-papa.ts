import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { z } from 'zod';
import { close } from './serve.ts';

/** Where the fake listens: `PAPA_LIVE_URL` and `PAPA_TEST_URL` in vite.config.ts point here. */
const FAKE_PAPA_PORT = 29_418;

const CONTROL_URL = `http://127.0.0.1:${String(FAKE_PAPA_PORT)}/_control`;

export const FAKE_PAPA_SECRET = 'papa-secret';

interface Order {
  id: string;
  name: string;
  reference_id: string;
  parcel_order_status: string;
  description: string | null;
  car_type: unknown;
  other_receive_phone: string;
  driver_info: Record<string, unknown> | null;
  unpaid_amount: number;
  created_at: string;
}

const Body = z.record(z.string(), z.unknown());

const textOf = async (request: IncomingMessage) => {
  let text = '';

  for await (const chunk of request) text += String(chunk);

  return text;
};

const str = (value: unknown) => (typeof value === 'string' ? value : '');

type Fields = Record<string, unknown>;

type Answer = { status: number; body: unknown };

// One fake per process (`papa-global.ts`), so its state lives here.
const orders = new Map<string, Order>();
const control = { loseCreateAnswer: false };
let next = 1;

const ok = (data: unknown): Answer => ({ status: 200, body: { success: true, data } });

const missing: Answer = { status: 404, body: { success: false, message: 'олдсонгүй' } };

const orderView = (order: Order) => ({
  id: order.id,
  code: `C-${order.id}`,
  reference_id: order.reference_id,
  pincode: '1234',
  amount: 5_000,
  unpaid_amount: order.unpaid_amount,
  parcel_order_status: order.parcel_order_status,
  parcel_order_status_date: new Date().toISOString(),
  driver_info: order.driver_info,
  car_info: order.driver_info ? { type: 'MOPED', plate: '1234УБА' } : null,
  cargo: { id: `cargo-${order.id}`, shipping_id: null, user_price: 5_000 },
});

const orderOf = (body: Fields) => orders.get(str(body.id));

/** Moves the order to `status`, or answers it missing. */
const setStatus = (body: Fields, status: string) => {
  const order = orderOf(body);

  if (!order) return missing;

  order.parcel_order_status = status;

  return ok(orderView(order));
};

/** Papa moves the order on, as a driver would; a driver shows on CREATING_SHIPPING and START. */
const move = (id: string, status: string) => {
  const order = orders.get(id);

  if (!order) throw new Error(`no Papa order ${id}`);

  order.parcel_order_status = status;
  order.driver_info = ['CREATING_SHIPPING', 'START'].includes(status)
    ? {
        firstname: 'Bat',
        lastname: 'D',
        phone: '99112233',
        latitude: 47.91,
        longitude: 106.92,
        heading: 90,
      }
    : null;

  if (status === 'COMPLETED') order.unpaid_amount = 0;
};

const createOrder = (body: Fields): Answer => {
  const cargo = Body.parse(body.cargo);

  const order: Order = {
    id: `po-${String(next++)}`,
    name: str(cargo.name),
    reference_id: str(body.reference_id),
    parcel_order_status: 'NEW',
    description: typeof body.description === 'string' ? body.description : null,
    car_type: body.car_type,
    other_receive_phone: str(cargo.other_receive_phone),
    driver_info: null,
    unpaid_amount: 5_000,
    created_at: new Date().toISOString(),
  };

  orders.set(order.id, order);

  if (!control.loseCreateAnswer) return ok(orderView(order));

  control.loseCreateAnswer = false;

  return { status: 503, body: { success: false, message: 'gateway timeout' } };
};

const ACCOUNT_ROUTES: Record<string, (body: Fields) => Answer> = {
  '/auth/token': (body) =>
    body.client_secret === FAKE_PAPA_SECRET
      ? ok({ access_token: 'token-1', staff_id: null })
      : { status: 401, body: { success: false, message: 'client буруу' } },
  '/client/get': () => ok({ staff_id: 'staff-1', owner_id: 'biz-1' }),
  '/app/init': () =>
    ok({
      locations: [{ id: 7, name: 'Хан-Уул' }],
      categories: [{ id: 'cat-1', name: 'Хоол' }],
      conditions: [{ id: 'cond-1', name: 'Энгийн' }],
    }),
  '/address': () =>
    ok({
      count: 1,
      rows: [
        { id: 'addr-1', address: 'Shop', location_id: 7, latitude: '47.9', longitude: '106.9' },
      ],
    }),
  '/wallet/fiat': () => ok({ code: 'W-1', balance: '100000', hold: '1000', allow_negative: false }),
};

const ORDER_ROUTES: Record<string, (body: Fields) => Answer> = {
  '/point/elastic': (body) => ok(str(body.latitude) === '0' ? [] : [{ id: 'point-1' }]),
  '/parcel_order/dynamic/calculate': () =>
    ok({
      id: `quote-${String(next++)}`,
      distance: '3.2',
      duration: 20,
      user_price: 5_000,
      expire_timestamp: Math.floor(Date.now() / 1000) + 600,
    }),
  '/parcel_order/dynamic/create': createOrder,
  '/parcel_order': (body) =>
    ok({
      rows: [...orders.values()]
        .filter((order) => order.name === str(Body.parse(body.filter).order_name))
        .map((order) => ({
          id: order.id,
          name: order.name,
          parcel_order_status: order.parcel_order_status,
          created_at: order.created_at,
        })),
    }),
  '/parcel_order/dynamic/confirm': (body) => setStatus(body, 'CONFIRM'),
  '/parcel_order/dynamic/get': (body) => {
    const order = orderOf(body);

    return order ? ok(orderView(order)) : missing;
  },
  '/parcel_order/get': (body) =>
    ok({ cargos: [{ id: `cargo-${str(body.id)}`, shipping_id: `ship-${str(body.id)}` }] }),
  '/shipping/get': () => ok({ end_pincode: '9876', is_approve_image: false }),
  '/parcel_order/confirm/cancel': (body) => setStatus(body, 'USER_CANCELLED'),
};

const ROUTES = { ...ACCOUNT_ROUTES, ...ORDER_ROUTES };

/** How tests steer the fake (`papaControl`). */
const CONTROLS: Record<string, (body: Fields) => unknown> = {
  '/move': (body) => move(str(body.id), str(body.status)),
  '/lose-create': () => {
    control.loseCreateAnswer = true;
  },
  '/orders': (body) =>
    [...orders.values()].filter((order) => order.reference_id === str(body.referenceId)),
};

/** Papa's answer to a request, or a control's. */
const answerOf = (path: string, body: Fields, authorization: string | undefined): Answer => {
  const steer = path.startsWith('/_control') ? CONTROLS[path.slice('/_control'.length)] : undefined;

  if (steer) return { status: 200, body: steer(body) ?? null };

  const papaPath = path.replace(/^\/api\/v4/, '');
  const route = ROUTES[papaPath];
  const open = papaPath === '/auth/token' || papaPath === '/app/init';

  if (!route) return { status: 404, body: { success: false, message: 'no route' } };

  if (!open && authorization !== 'Bearer token-1') {
    return { status: 401, body: { success: false, message: 'unauthorized' } };
  }

  return route(body);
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
};
