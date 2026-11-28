import { ORPCError } from '@orpc/server';
import type { PAPA_SIZES } from '#/db/schema/papa.ts';
import { confirmOrder, createOrder, findOrder, quote, type PapaCreate } from './api.ts';
import { askPapa, asOrpc, papaFor } from './connection.ts';
import { syncDeal } from './deal.ts';
import {
  carTypesOf,
  driverNote,
  fromPapaOrder,
  fromTugrik,
  LOCAL,
  mnPhone,
  RESENDABLE,
} from './mapping.ts';
import {
  configOf,
  type Delivery,
  keepOrderPin,
  saveDelivery,
  saveWhile,
  type Target,
  targetOf,
  updateDelivery,
} from './state.ts';
import { isUncertain, type Papa } from './transport.ts';

// Pricing a delivery, then sending it: Papa creates the order from the price and announces it
// to drivers. A send that may have reached Papa never creates a second order.

const RECEIVER_NAME_MAX = 100;

interface QuoteInput {
  address: string;
  latitude: number;
  longitude: number;
  size?: (typeof PAPA_SIZES)[number] | null;
}

interface SendInput {
  receiverName?: string | null;
  receiverPhone?: string | null;
  note?: string | null;
  receiverPays?: boolean;
}

/** A failed send that reached Papa, or may have: it still owns a Papa order. */
const ownsOrder = (row: Delivery | undefined) =>
  row?.status === LOCAL.failed && Boolean(row.papaOrderId || row.createUncertain);

/** What a new price clears: the Papa order and everything Papa said about it. */
const FRESH = {
  papaOrderId: null,
  code: null,
  pincode: null,
  endPincode: null,
  cargoId: null,
  shippingId: null,
  isPaid: false,
  unpaidAmount: null,
  hasPhotoProof: false,
  driverName: null,
  driverPhone: null,
  driverLatitude: null,
  driverLongitude: null,
  driverHeading: null,
  carType: null,
  carPlate: null,
  deliveredAt: null,
  closedAt: null,
  cancelReason: null,
  cancelledBy: null,
  createUncertain: false,
  error: null,
};

/** Prices the order's delivery to the pin; a new price replaces an ended delivery. */
export const quoteDelivery = async (orgId: string, orderId: string, input: QuoteInput) => {
  const { order, config, row } = await targetOf(orgId, orderId);
  const papaConfig = configOf(config);

  if (row && !RESENDABLE.includes(row.status)) {
    throw new ORPCError('CONFLICT', { message: `The delivery is already ${row.status}` });
  }

  if (ownsOrder(row)) {
    throw new ORPCError('CONFLICT', {
      message:
        'This delivery already has a Papa order: send it again to finish, or cancel it first',
    });
  }

  const { papa } = await papaFor(orgId);
  const size = input.size ?? papaConfig.size ?? 'SMALL';

  const price = await askPapa(() =>
    quote(papa, {
      addressId: papaConfig.addressId,
      latitude: input.latitude,
      longitude: input.longitude,
      size,
    }),
  );

  const values = {
    ...FRESH,
    status: LOCAL.quoted,
    quoteId: price.id,
    quoteExpiresAt: price.expire_timestamp ? new Date(price.expire_timestamp * 1000) : null,
    price: fromTugrik(price.user_price),
    distance: price.distance ?? null,
    duration:
      price.duration === null || price.duration === undefined ? null : Math.round(price.duration),
    toAddress: input.address.trim().slice(0, 500),
    toLatitude: input.latitude,
    toLongitude: input.longitude,
    size,
  };

  // Only if nothing changed while Papa priced it: a send meanwhile is not turned back.
  const saved = row
    ? await saveWhile(orgId, row.id, row.status, values)
    : await saveDelivery(orgId, order, values);

  if (!saved) {
    throw new ORPCError('CONFLICT', {
      message: 'The delivery changed while getting a price; try again',
    });
  }

  await keepOrderPin(orgId, order, input);

  return saved;
};

/** The stored price a send uses; a failed send that owns a Papa order is a retry. */
const sendable = (row: Delivery | undefined) => {
  if (!row?.quoteId || (row.status !== LOCAL.quoted && !ownsOrder(row))) {
    throw new ORPCError('BAD_REQUEST', { message: 'Get a delivery price before sending to Papa' });
  }

  if (row.quoteExpiresAt && row.quoteExpiresAt < new Date()) {
    throw new ORPCError('BAD_REQUEST', { message: 'The delivery price expired; get a new one' });
  }

  return { ...row, quoteId: row.quoteId };
};

/** What a send knows about its Papa order; kept when the send fails. */
interface SendState {
  papaOrderId: string | null;
  createUncertain: boolean;
}

/**
 * The Papa order behind this send, made at most once: one a lost answer left behind is found by
 * the order's id first. Its id is kept before anything else happens.
 */
const ensureOrder = async (
  papa: Papa,
  orgId: string,
  rowId: string,
  input: PapaCreate,
  state: SendState,
) => {
  if (state.papaOrderId) return state.papaOrderId;

  const recover = async () =>
    (await findOrder(papa, input.referenceId, input.name).catch(() => undefined))?.id;

  let papaOrderId = state.createUncertain ? await recover() : undefined;

  if (!papaOrderId) {
    try {
      papaOrderId = (await createOrder(papa, input)).id;
    } catch (error) {
      if (!isUncertain(error)) throw error;

      papaOrderId = await recover();

      if (!papaOrderId) {
        state.createUncertain = true;
        throw error;
      }
    }
  }

  state.papaOrderId = papaOrderId;
  state.createUncertain = false;

  // Kept before confirming, so a failed confirm retries without creating.
  await updateDelivery(orgId, rowId, { papaOrderId, createUncertain: false });

  return papaOrderId;
};

const createInput = (
  target: Target,
  row: Delivery & { quoteId: string },
  input: SendInput,
  staffId: string,
) => {
  const papaConfig = configOf(target.config);
  const receiverPhone = mnPhone(input.receiverPhone ?? target.order.deliveryInfo?.phone);

  if (!receiverPhone) {
    throw new ORPCError('BAD_REQUEST', { message: "Enter the receiver's 8-digit phone" });
  }

  if (!papaConfig.categoryId || !papaConfig.conditionId) {
    throw new ORPCError('BAD_REQUEST', {
      message: "Pick Papa's cargo category and condition in the POS's Papa settings",
    });
  }

  const receiverName = input.receiverName?.trim().slice(0, RECEIVER_NAME_MAX) || null;

  const note = driverNote({
    receiverName,
    note: input.note ?? target.order.deliveryInfo?.description,
    items: target.lines,
  });

  const create: PapaCreate = {
    quoteId: row.quoteId,
    staffId,
    referenceId: target.order.id,
    name: `Order ${target.order.number}`,
    carTypes: carTypesOf(papaConfig.carGroups),
    categoryId: papaConfig.categoryId,
    conditionId: papaConfig.conditionId,
    note,
    receiverPhone,
    receiverPays: Boolean(input.receiverPays),
  };

  return { create, receiverName, receiverPhone, note };
};

/** Creates the Papa order from the stored price and announces it to drivers. */
export const sendDelivery = async (
  orgId: string,
  orderId: string,
  input: SendInput,
  userId: string | null,
) => {
  const target = await targetOf(orgId, orderId);
  const row = sendable(target.row);
  const { settings, papa } = await papaFor(orgId);

  const { create, receiverName, receiverPhone, note } = createInput(
    target,
    row,
    input,
    settings.staffId,
  );

  // Claimed first, so a double click can't create two orders.
  const claimed = await saveWhile(orgId, row.id, row.status, { status: LOCAL.sending });

  if (!claimed) throw new ORPCError('CONFLICT', { message: 'The delivery is already being sent' });

  const state: SendState = { papaOrderId: row.papaOrderId, createUncertain: row.createUncertain };

  try {
    const papaOrderId = await ensureOrder(papa, orgId, row.id, create, state);
    const confirmed = await confirmOrder(papa, papaOrderId);
    const now = new Date();

    const sent = await updateDelivery(orgId, row.id, {
      ...fromPapaOrder(row, confirmed, now),
      carTypes: create.carTypes,
      receiverName,
      receiverPhone,
      note,
      createUncertain: false,
      error: null,
      sentBy: userId,
      sentAt: now,
    });

    await syncDeal(orgId, orderId);

    return sent;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const owns = Boolean(state.papaOrderId) || state.createUncertain;

    // Back to QUOTED only when Papa surely holds no order for this send.
    await updateDelivery(orgId, row.id, {
      status: owns ? LOCAL.failed : LOCAL.quoted,
      papaOrderId: state.papaOrderId,
      createUncertain: state.createUncertain,
      error: state.createUncertain
        ? `${message}. Papa may have made the order; sending again looks for it before making another`
        : message,
    });

    throw asOrpc(error);
  }
};
