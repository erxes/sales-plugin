import { z } from 'zod';

// The fake Papa's state and the answers its routes build from it. One fake serves every test
// file (`papa-global.ts`), so the state lives here, once per process.

export interface Order {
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

export const FAKE_PAPA_SECRET = 'papa-secret';

export const Body = z.record(z.string(), z.unknown());

export type Fields = Record<string, unknown>;

export type Answer = { status: number; body: unknown };

/** A route's answer to `body`, from the client id the caller signed in with. */
export type Route = (body: Fields, clientId: string) => Answer;

export const str = (value: unknown) => (typeof value === 'string' ? value : '');

export const orders = new Map<string, Order>();

export const control = { loseCreateAnswer: false };

/** What the fake was asked to do that leaves no order behind: staff made, addresses added. */
export const made: { path: string; body: Fields }[] = [];

let next = 1;

/** A fresh id with `prefix`. */
export const nextId = (prefix: string) => `${prefix}-${String(next++)}`;

export const ok = (data: unknown): Answer => ({ status: 200, body: { success: true, data } });

export const refused = (message: string): Answer => ({
  status: 400,
  body: { success: false, message },
});

export const missing: Answer = { status: 404, body: { success: false, message: 'олдсонгүй' } };

export const orderView = (order: Order) => ({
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

/** The order an id names, as Papa's own ids or the cargo, shipping and photo ids made from it. */
export const orderOf = (id: unknown) => orders.get(str(id).replace(/^(cargo|ship|photo)-/, ''));

/** Papa moves the order on, as a driver would; a driver shows on CREATING_SHIPPING and START. */
export const move = (order: Order, status: string) => {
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

/** Moves the order `body.id` names to `status`, or answers it missing. */
export const setStatus = (body: Fields, status: string) => {
  const order = orderOf(body.id);

  if (!order) return missing;

  move(order, status);

  return ok(orderView(order));
};
