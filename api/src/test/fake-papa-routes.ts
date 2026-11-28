import {
  type Answer,
  Body,
  control,
  FAKE_PAPA_SECRET,
  type Fields,
  made,
  missing,
  move,
  nextId,
  type Order,
  ok,
  orderOf,
  orders,
  orderView,
  type Route,
  refused,
  setStatus,
  str,
} from './fake-papa-store.ts';

// Papa's endpoints as the fake answers them. Some answer by the client id the caller signed in
// with, so a test picks Papa's behaviour by the account it saves:
// - `no-staff`: the account has no staff member yet, and none listed
// - `list-staff`: no staff member on the token or client, a list to pick the active admin from
// - `many-addresses`: 25 pick-up addresses, over two pages
// - `low-wallet`: the wallet can't pay a fee

const ADDRESS_COUNT = 25;

const addressRow = (index: number) => ({
  id: `addr-${String(index)}`,
  address: `Shop ${String(index)}`,
  location_id: 7,
  latitude: '47.9',
  longitude: '106.9',
});

/** The account's pick-up addresses, a page at a time as Papa pages them. */
const addressPage = (body: Fields, clientId: string) => {
  if (clientId !== 'many-addresses') return ok({ count: 1, rows: [addressRow(1)] });

  const offset = Body.parse(body.offset);
  const page = Number(offset.page);
  const limit = Number(offset.limit);
  const all = Array.from({ length: ADDRESS_COUNT }, (_, index) => addressRow(index + 1));

  return ok({ count: ADDRESS_COUNT, rows: all.slice((page - 1) * limit, page * limit) });
};

const STAFF_LIST = [
  { id: 'staff-manager', role: 'MANAGER', is_active: true },
  { id: 'staff-old-admin', role: 'SUPER_ADMIN', is_active: false },
  { id: 'staff-admin', role: 'SUPER_ADMIN', is_active: true },
];

const ACCOUNT_ROUTES: Record<string, Route> = {
  '/auth/token': (body) =>
    body.client_secret === FAKE_PAPA_SECRET
      ? ok({ access_token: `token-${str(body.client_id)}`, staff_id: null })
      : { status: 401, body: { success: false, message: 'client буруу' } },
  '/client/get': (_, clientId) =>
    ok({ staff_id: clientId.endsWith('-staff') ? null : 'staff-1', owner_id: 'biz-1' }),
  '/staff': (_, clientId) => ok({ staffs: clientId === 'list-staff' ? STAFF_LIST : [] }),
  '/staff/create': (body) => {
    made.push({ path: '/staff/create', body });

    return ok({ id: 'staff-new', role: str(body.role), is_active: true });
  },
  '/app/init': () =>
    ok({
      locations: [{ id: 7, name: 'Хан-Уул' }],
      categories: [{ id: 'cat-1', name: 'Хоол' }],
      conditions: [{ id: 'cond-1', name: 'Энгийн' }],
    }),
  '/address': addressPage,
  '/address/create': (body) => {
    made.push({ path: '/address/create', body });

    return ok({ id: 'addr-new', ...body });
  },
  '/wallet/fiat': () => ok({ code: 'W-1', balance: '100000', hold: '1000', allow_negative: false }),
};

const createOrder = (body: Fields): Answer => {
  const cargo = Body.parse(body.cargo);

  const order: Order = {
    id: nextId('po'),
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

const ORDER_ROUTES: Record<string, Route> = {
  '/point/elastic': (body) => ok(str(body.latitude) === '0' ? [] : [{ id: 'point-1' }]),
  // `addr-outside` stands for a pick-up address outside Papa's area.
  '/parcel_order/dynamic/calculate': (body) =>
    str(body.address_id) === 'addr-outside'
      ? refused('Мэдээлэл буруу байна')
      : ok({
          id: nextId('quote'),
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
    const order = orderOf(body.id);

    return order ? ok(orderView(order)) : missing;
  },
  '/parcel_order/get': (body) =>
    ok({ cargos: [{ id: `cargo-${str(body.id)}`, shipping_id: `ship-${str(body.id)}` }] }),
  '/shipping/get': () => ok({ end_pincode: '9876', is_approve_image: false }),
  '/parcel_order/confirm/cancel': (body) => setStatus(body, 'USER_CANCELLED'),
};

/** Papa takes the fee, from the wallet or as paid outside it. */
const paid = (body: Fields) => {
  const order = orderOf(body.object_id ?? body.id);

  if (!order) return missing;

  move(order, 'COMPLETED');

  return ok(null);
};

const ACTION_ROUTES: Record<string, Route> = {
  // Only a driver who accepted it: before that the store cancels the announcement.
  '/parcel_order/cancel': (body) =>
    orderOf(body.id)?.parcel_order_status === 'CREATING_SHIPPING'
      ? setStatus(body, 'USER_CANCELLED')
      : refused('Цуцлах боломжгүй'),
  '/parcel_order/end_cargo': (body) => setStatus(body, 'END'),
  '/invoice/create/wallet': (body, clientId) =>
    clientId === 'low-wallet' ? refused('Хэтэвчийн үлдэгдэл хүрэлцэхгүй байна') : paid(body),
  '/parcel_order/cash_payment': paid,
  // The driver's photo once they started: the shipping's order, as Papa's own id for it.
  '/approve/image/get': (body) => {
    const order = orderOf(body.shipping_id);

    return ok(
      order?.parcel_order_status === 'START'
        ? {
            id: `photo-${order.id}`,
            image: 'https://papa.test/photo.jpg',
            other_receive_name: 'Saraa',
            other_receive_phone: 99_112_233,
            description: 'Left at the door',
          }
        : null,
    );
  },
  '/approve/image/success': (body) => setStatus(body, 'END'),
};

export const ROUTES: Record<string, Route> = {
  ...ACCOUNT_ROUTES,
  ...ORDER_ROUTES,
  ...ACTION_ROUTES,
};
