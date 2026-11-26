import { z } from 'zod';
import {
  AddressPage,
  ClientInfo,
  OrderList,
  PapaAddress,
  PapaOrder,
  PapaPhoto,
  ParcelOrder,
  Points,
  Quote,
  References,
  Shipping,
  Staff,
  StaffList,
  Wallet,
} from './answers.ts';
import { type Papa, PapaError, send } from './transport.ts';

// Papa's endpoints, one function each, on a connection from `connect`.

/** Papa caps list pages at 20. */
const PAGE_SIZE = 20;

const MAX_ADDRESS_PAGES = 10;

/** At most this many same-named orders are checked when one is looked up by its erxes order. */
const LOOKUP_LIMIT = 3;

/** Papa orders that can no longer be the live one behind an erxes order. */
export const PAPA_ENDED = ['CANCELLED', 'USER_CANCELLED', 'EXPIRED'];

/** What a delivery is created with; Papa takes the quote inside the cargo. */
export interface PapaCreate {
  quoteId: string;
  staffId: string;
  referenceId: string;
  name: string;
  carTypes: string[];
  categoryId: string;
  conditionId: string;
  note: string;
  receiverPhone: string;
  receiverPays: boolean;
}

export const references = (papa: Papa) => send(papa.url, '/app/init', {}, References);

/**
 * The staff member orders are created as: the token's, the client's, or its first active
 * admin; null when the account has none yet.
 */
export const findStaffId = async (papa: Papa, tokenStaffId: string | null | undefined) => {
  if (tokenStaffId) return tokenStaffId;

  const info = await papa.call('/client/get', {}, ClientInfo);

  if (info.staff_id) return info.staff_id;

  const { staffs } = await papa.call('/staff', {}, StaffList);
  const active = (staffs ?? []).filter((one) => one.is_active !== false);

  return (active.find((one) => one.role === 'SUPER_ADMIN') ?? active[0])?.id ?? null;
};

export const createStaff = (
  papa: Papa,
  input: { phone: string; email: string; firstname: string; lastname: string },
) => papa.call('/staff/create', { ...input, role: 'SUPER_ADMIN' }, Staff);

/** The account's pick-up addresses, page by page until Papa has no more. */
const addressPages = async (
  papa: Papa,
  page: number,
  before: PapaAddress[],
): Promise<PapaAddress[]> => {
  const result = await papa.call(
    '/address',
    { filter: { query: '' }, offset: { page, limit: PAGE_SIZE } },
    AddressPage,
  );

  const rows = result.rows ?? [];
  const all = [...before, ...rows];

  const last =
    rows.length < PAGE_SIZE || all.length >= (result.count ?? 0) || page >= MAX_ADDRESS_PAGES;

  return last ? all : addressPages(papa, page + 1, all);
};

export const addresses = (papa: Papa) => addressPages(papa, 1, []);

export const createAddress = (
  papa: Papa,
  input: {
    staffId: string;
    locationId: string;
    address: string;
    latitude: number;
    longitude: number;
  },
) =>
  papa.call(
    '/address/create',
    {
      staff_id: input.staffId,
      location_id: input.locationId,
      address: input.address,
      latitude: String(input.latitude),
      longitude: String(input.longitude),
    },
    PapaAddress,
  );

/** Papa prices a delivery to the Papa point nearest the drop-off, within about a kilometre. */
export const quote = async (
  papa: Papa,
  input: { addressId: string; latitude: number; longitude: number; size: string },
) => {
  const points = await papa.call(
    '/point/elastic',
    { latitude: String(input.latitude), longitude: String(input.longitude) },
    Points,
  );

  const pointId = points?.[0]?.id;

  if (!pointId) {
    throw new PapaError('Papa has no delivery point within about 1 km of this pin', 400);
  }

  try {
    return await papa.call(
      '/parcel_order/dynamic/calculate',
      {
        order_type: 'PARCEL_ORDER',
        size: input.size,
        address_id: input.addressId,
        to_point_id: pointId,
      },
      Quote,
    );
  } catch (error) {
    // Papa answers "мэдээлэл буруу" when the pick-up address is outside its area.
    if (error instanceof PapaError && /буруу/i.test(error.message)) {
      throw new PapaError(
        `${error.message}. Papa refused the POS's pick-up address: pick one inside Papa's area in the POS's Papa settings`,
        error.status,
      );
    }

    throw error;
  }
};

export const createOrder = (papa: Papa, input: PapaCreate) =>
  papa.call(
    '/parcel_order/dynamic/create',
    {
      staff_id: input.staffId,
      reference_id: input.referenceId,
      car_type: input.carTypes,
      category_id: input.categoryId,
      condition_id: input.conditionId,
      is_description: Boolean(input.note),
      description: input.note || null,
      is_audio: false,
      audio_id: null,
      cargo: {
        reference_id: input.referenceId,
        name: input.name,
        quantity: 1,
        weigth_type: 'BOX',
        other_receive_phone: input.receiverPhone,
        is_other_receive_pay: input.receiverPays,
        dynamic_price_id: input.quoteId,
        is_rural_transfer: false,
        is_image: false,
        image: null,
        schedule_type: 'THREE_HOURS',
      },
    },
    PapaOrder,
  );

export const getOrder = (papa: Papa, id: string) =>
  papa.call('/parcel_order/dynamic/get', { id }, PapaOrder);

/**
 * The live Papa order made for an erxes order. The list has no `reference_id`, so rows are
 * matched by name and each is confirmed by the `reference_id` its own read answers.
 */
export const findOrder = async (papa: Papa, referenceId: string, name: string) => {
  const list = await papa.call(
    '/parcel_order',
    { filter: { query: '', order_name: name }, offset: { page: 1, limit: PAGE_SIZE } },
    OrderList,
  );

  const candidates = (list.rows ?? [])
    .filter((row) => row.name === name && !PAPA_ENDED.includes(row.parcel_order_status ?? ''))
    .toSorted((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))
    .slice(0, LOOKUP_LIMIT);

  const read = await Promise.all(candidates.map((row) => getOrder(papa, row.id)));

  return read.find((order) => order.reference_id === referenceId);
};

/** Announces the order to drivers. */
export const confirmOrder = (papa: Papa, id: string) =>
  papa.call('/parcel_order/dynamic/confirm', { id, wish_type: 'ALL', driver_ids: [] }, PapaOrder);

/** The cargo's shipping, which only the regular read documents. */
export const shippingIdOf = async (papa: Papa, id: string, cargoId: string | null) => {
  const { cargos } = await papa.call('/parcel_order/get', { id }, ParcelOrder);

  return (cargos?.find((one) => one.id === cargoId) ?? cargos?.[0])?.shipping_id ?? null;
};

export const shipping = (papa: Papa, id: string) => papa.call('/shipping/get', { id }, Shipping);

/** Before a driver accepted it. */
export const cancelAnnounced = (papa: Papa, id: string) =>
  papa.call('/parcel_order/confirm/cancel', { id }, z.unknown());

/** Accepted, not started. */
export const cancelAccepted = (papa: Papa, id: string) =>
  papa.call('/parcel_order/cancel', { id }, z.unknown());

/** The store closes a started cargo itself, without pincode or photo. */
export const endCargo = (papa: Papa, cargoId: string) =>
  papa.call(
    '/parcel_order/end_cargo',
    { id: cargoId, is_partner: false, partner_id: null },
    z.unknown(),
  );

export const wallet = async (papa: Papa) => {
  const info = await papa.call('/client/get', {}, ClientInfo);

  if (!info.owner_id) throw new PapaError('Papa did not say which business this account is', 502);

  return papa.call('/wallet/fiat', { partner_id: info.owner_id }, Wallet);
};

export const payFromWallet = (papa: Papa, id: string, staffId: string) =>
  papa.call(
    '/invoice/create/wallet',
    {
      staff_id: staffId,
      object_id: id,
      object_type: 'PARCEL_ORDER',
      is_tip: false,
      tip_amount: null,
    },
    z.unknown(),
  );

/** The fee was paid outside Papa (cash, transfer). */
export const markPaidOutside = (papa: Papa, id: string) =>
  papa.call('/parcel_order/cash_payment', { id, is_tip: false, tip_amount: null }, z.unknown());

export const photo = (papa: Papa, shippingId: string) =>
  papa.call('/approve/image/get', { shipping_id: shippingId }, PapaPhoto.nullable());

export const approvePhoto = (papa: Papa, id: string) =>
  papa.call('/approve/image/success', { id }, z.unknown());
