import { currencyDigits } from '@erxes/core-contract/money';
import type { PAPA_AUTO_SEND_MISSING, PAPA_DEAL_STEPS, papaDeliveries } from '#/db/schema/papa.ts';
import type { DeliveryInfo } from '#/db/schema/posPayments.ts';
import type { PAPA_CAR_GROUPS } from '#/db/schema/posSettings.ts';
import type { PapaOrder } from './answers.ts';
import { PAPA_ENDED } from './api.ts';

// What Papa's answers mean for erxes: pure functions, tested without Papa.

type Row = typeof papaDeliveries.$inferSelect;

type DealStep = (typeof PAPA_DEAL_STEPS)[number];

/** Statuses erxes keeps before Papa holds the order. */
export const LOCAL = {
  draft: 'DRAFT',
  quoted: 'QUOTED',
  sending: 'SENDING',
  failed: 'FAILED',
} as const;

/** From these a delivery can be priced and sent again. */
export const RESENDABLE: string[] = [LOCAL.draft, LOCAL.quoted, LOCAL.failed, ...PAPA_ENDED];

/** From these the store can still cancel. */
export const CANCELLABLE = ['NEW', 'CONFIRM', 'CREATING_SHIPPING'];

/** The cargo has (or had) a shipping. */
export const SHIPPING = ['CREATING_SHIPPING', 'START', 'END', 'COMPLETED'];

export const DELIVERED = ['END', 'COMPLETED'];

/** Papa still works on these: the refresh job asks about them. */
export const LIVE = ['NEW', 'CONFIRM', 'CREATING_SHIPPING', 'START', 'END'];

const STEP_BY_STATUS: Record<string, DealStep> = {
  CONFIRM: 'sent',
  CREATING_SHIPPING: 'inTransit',
  START: 'inTransit',
  END: 'delivered',
  COMPLETED: 'delivered',
  USER_CANCELLED: 'cancelled',
  CANCELLED: 'failed',
  EXPIRED: 'failed',
};

const STEP_RANK: Record<DealStep, number> = {
  sent: 1,
  inTransit: 2,
  delivered: 3,
  cancelled: 3,
  failed: 3,
};

/** The deal step a Papa status stands for; local statuses and NEW move nothing. */
export const dealStepOf = (status: string): DealStep | undefined => STEP_BY_STATUS[status];

/** Forward only within one Papa order; a resend starts over. */
export const movesDeal = (
  row: Pick<Row, 'dealStep' | 'dealPapaOrderId'>,
  step: DealStep,
  papaOrderId: string,
) =>
  !row.dealStep || row.dealPapaOrderId !== papaOrderId || STEP_RANK[step] > STEP_RANK[row.dealStep];

type CarGroup = (typeof PAPA_CAR_GROUPS)[number];

const CAR_TYPES: Record<CarGroup, string[]> = {
  car: ['PASSANGER_CAR'],
  light: ['ON_FOOT', 'MOPED', 'BICYCLE'],
};

/** Papa's `car_type` values for the POS's groups; none picked: every group. */
export const carTypesOf = (groups: CarGroup[] | undefined) => {
  const picked: readonly CarGroup[] = groups?.length ? groups : ['car', 'light'];

  return [...new Set(picked.flatMap((group) => CAR_TYPES[group]))];
};

/** Tögrög as Papa says them, in the smallest unit erxes keeps money in. */
export const fromTugrik = (amount: number | null | undefined) =>
  amount === null || amount === undefined ? null : Math.round(amount * 10 ** currencyDigits('MNT'));

/** An 8-digit Mongolian number, as Papa takes it: spaces, dashes and +976 dropped. */
export const mnPhone = (value: string | null | undefined) => {
  const digits = (value ?? '').replace(/\D/g, '');
  const local = digits.length === 11 && digits.startsWith('976') ? digits.slice(3) : digits;

  return /^\d{8}$/.test(local) ? local : null;
};

/** Papa's `description` holds 500 characters. */
const NOTE_MAX = 500;

/**
 * The note the driver gets: the receiver, the store's note, then the goods. Papa has no field
 * for the receiver's name or the goods; when the note runs long the goods are cut first.
 */
export const driverNote = (
  {
    receiverName,
    note,
    items,
  }: {
    receiverName?: string | null;
    note?: string | null;
    items: { name: string; quantity: number }[];
  },
  max = NOTE_MAX,
) => {
  const head = [
    receiverName?.trim() ? `Хүлээн авагч: ${receiverName.trim()}` : '',
    note?.trim() ?? '',
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, max);

  const goods = items
    .filter((item) => item.name && item.quantity > 0)
    .map((item) => `${item.name} ×${String(item.quantity)}`)
    .join(', ');

  const room = max - head.length - (head ? 1 : 0);

  if (!goods || room < 12) return head;

  const line = `Бараа: ${goods}`;
  const fitted = line.length <= room ? line : `${line.slice(0, room - 1)}…`;

  return head ? `${head}\n${fitted}` : fitted;
};

// Only a time that states its zone: a zoneless Papa time would be read hours off.
const ZONED = /T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;

/** When Papa says the order reached its status, or `fallback`. */
const statusDate = (order: PapaOrder, fallback: Date) => {
  const value = order.parcel_order_status_date;
  const date = value && ZONED.test(value) ? new Date(value) : null;

  return date && !Number.isNaN(date.getTime()) ? date : fallback;
};

const nameOf = (person: { firstname?: string | null; lastname?: string | null }) =>
  [person.lastname, person.firstname].filter(Boolean).join(' ') || null;

/**
 * The row's columns from Papa's order. Papa drops the driver and vehicle once the order is
 * over, so the last ones seen stay; delivered and closed keep the first time they were seen.
 */
export const fromPapaOrder = (row: Row | undefined, order: PapaOrder, now: Date) => {
  const status = order.parcel_order_status;
  const at = statusDate(order, now);
  const driver = order.driver_info;
  const unpaid = order.unpaid_amount;

  return {
    status,
    papaOrderId: order.id,
    code: order.code ?? row?.code ?? null,
    pincode: order.pincode ?? row?.pincode ?? null,
    price: fromTugrik(order.amount ?? order.cargo?.user_price) ?? row?.price ?? null,
    // Papa's `is_paid` means "can be paid now": paid is COMPLETED or nothing left unpaid.
    isPaid: status === 'COMPLETED' || unpaid === 0,
    unpaidAmount: fromTugrik(unpaid),
    cargoId: order.cargo?.id ?? row?.cargoId ?? null,
    shippingId: order.cargo?.shipping_id ?? row?.shippingId ?? null,
    driverName: (driver && nameOf(driver)) ?? row?.driverName ?? null,
    driverPhone: driver?.phone ?? row?.driverPhone ?? null,
    driverLatitude: driver?.latitude ?? null,
    driverLongitude: driver?.longitude ?? null,
    driverHeading: driver?.heading ?? null,
    carType: order.car_info?.type ?? row?.carType ?? null,
    carPlate: order.car_info?.plate ?? row?.carPlate ?? null,
    deliveredAt: row?.deliveredAt ?? (DELIVERED.includes(status) ? at : null),
    closedAt: row?.closedAt ?? (PAPA_ENDED.includes(status) ? at : null),
    checkedAt: now,
  };
};

type Missing = (typeof PAPA_AUTO_SEND_MISSING)[number];

/** What sending a till's delivery on its own takes from it, and what it lacks. */
export const autoSendPlan = (info: DeliveryInfo | null) => {
  const address = info?.address?.trim() ?? '';
  const pin = info?.location ?? null;
  const phone = mnPhone(info?.phone);

  const missing: Missing[] = [
    ...(address ? [] : ['address' as const]),
    ...(pin ? [] : ['pin' as const]),
    ...(phone ? [] : ['phone' as const]),
  ];

  return { address, pin, phone, note: info?.description ?? null, missing };
};
