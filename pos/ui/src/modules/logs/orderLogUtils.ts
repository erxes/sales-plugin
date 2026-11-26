import type { Outputs } from '@sales/pos-server';
import { z } from 'zod';
import { ORDER_STATUS_LABELS, ORDER_TYPE_LABELS } from '@/lib/constants';
import { formatDate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';

export type OrderLog = Outputs['logs']['list']['logs'][number];

type Tone = 'info' | 'secondary' | 'warning' | 'success' | 'destructive';

export const ORDER_LOG_SOURCES: Record<OrderLog['source'], { label: string; tone: Tone }> = {
  order: { label: 'Захиалга', tone: 'info' },
  cart: { label: 'Сагс', tone: 'secondary' },
  cover: { label: 'Хаалт', tone: 'warning' },
};

export const ORDER_LOG_ACTIONS: Record<OrderLog['action'], { label: string; tone: Tone }> = {
  create: { label: 'Үүсгэсэн', tone: 'success' },
  update: { label: 'Өөрчилсөн', tone: 'info' },
  cancel: { label: 'Цуцалсан', tone: 'destructive' },
  return: { label: 'Буцаалт', tone: 'warning' },
  delete: { label: 'Устгасан', tone: 'destructive' },
};

/** What a log changed, as its row names it: the order's number, or a cash-up or a cart. */
export const logTarget = (log: OrderLog) => {
  if (log.coverId) return 'Хаалт';

  if (log.orderId) return log.orderNumber ?? 'Захиалга';

  return 'Сагс';
};

/** The number a cashier looks the changed record up by: the order's, else the cash-up's or cart's id. */
export const logReference = (log: OrderLog) =>
  log.coverId ?? log.orderNumber ?? log.orderId ?? log.cartId ?? '';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** No value: nothing, an empty text or list, or an object of only those. */
export const isEmptyValue = (value: unknown): boolean => {
  if (value === null || value === undefined || value === '') return true;

  if (Array.isArray(value)) return !value.length;

  if (isRecord(value)) return Object.values(value).every(isEmptyValue);

  return false;
};

/** A logged value as text: a dash for none, yes or no, objects as JSON. */
const valueText = (value: unknown): string => {
  if (isEmptyValue(value)) return '—';

  if (typeof value === 'boolean') return value ? 'Тийм' : 'Үгүй';

  if (typeof value === 'string' || typeof value === 'number') return String(value);

  return JSON.stringify(value);
};

/** An object value's filled fields, or null for a value that is not an object. */
export const objectEntries = (value: unknown): [string, unknown][] | null =>
  isRecord(value) ? Object.entries(value).filter(([, entry]) => !isEmptyValue(entry)) : null;

const FIELD_LABELS: Record<string, string> = {
  status: 'Төлөв',
  totalAmount: 'Нийт дүн',
  directDiscount: 'Хөнгөлөлт',
  directIsAmount: 'Хөнгөлөлт дүнгээр',
  buyerName: 'Харилцагч',
  type: 'Захиалгын төрөл',
  billType: 'Баримтын төрөл',
  registerNumber: 'Регистрийн дугаар',
  slotCode: 'Ширээ',
  dueAt: 'Дуусах огноо',
  description: 'Тайлбар',
  isPre: 'Урьдчилсан захиалга',
  couponCode: 'Купон',
  returnInfo: 'Буцаалт',
  cashAmount: 'Бэлнээр',
  paidAmounts: 'Төлбөр',
  returnedAt: 'Огноо',
  returnedBy: 'Буцаасан',
  beginAt: 'Эхэлсэн',
  endAt: 'Дууссан',
  details: 'Задаргаа',
};

const BILL_TYPE_LABELS: Record<string, string> = {
  person: 'Иргэн',
  company: 'Байгууллага',
  inner: 'Дотоод',
};

const MONEY_FIELDS = new Set(['totalAmount', 'cashAmount']);

const DATE_FIELDS = new Set(['dueAt', 'returnedAt', 'beginAt', 'endAt']);

const labelOf = (labels: Record<string, string>, value: string) =>
  Object.hasOwn(labels, value) ? labels[value] : undefined;

/** A logged field's name in Mongolian, else the field itself. */
export const fieldLabel = (field: string) => labelOf(FIELD_LABELS, field) ?? field;

/**
 * Whether the order's discount at one side of the change was an amount: only a log that changed
 * `directIsAmount` says so, else it reads as a percent.
 */
export const discountIsAmount = (log: OrderLog, side: 'oldValue' | 'newValue') =>
  log.changes.find((change) => change.field === 'directIsAmount')?.[side] === true;

const numberText = (field: string, value: number, currency: string, isAmount: boolean) => {
  if (MONEY_FIELDS.has(field) || (field === 'directDiscount' && isAmount))
    return formatMoney(value, currency);

  if (field === 'directDiscount') return `${value}%`;

  return valueText(value);
};

/**
 * A logged value as the till names it: amounts as money (`directDiscount` too when `isAmount`,
 * else a percent), codes by their labels, dates.
 */
export const formatValue = (
  field: string,
  value: unknown,
  currency: string,
  isAmount = false,
): string => {
  if (typeof value === 'number') return numberText(field, value, currency, isAmount);

  if (typeof value !== 'string') return valueText(value);

  if (field === 'type') return labelOf(ORDER_TYPE_LABELS, value) ?? value;

  if (field === 'status') return labelOf(ORDER_STATUS_LABELS, value) ?? value;

  if (field === 'billType') return labelOf(BILL_TYPE_LABELS, value) ?? value;

  if (DATE_FIELDS.has(field) && !Number.isNaN(Date.parse(value)))
    return formatDate(new Date(value));

  return valueText(value);
};

const ITEM_FIELDS = new Set(['items', 'itemActions']);

/** The order's or cash-up's fields that changed; the cart lines are `itemChanges`. */
export const fieldChanges = (log: OrderLog) =>
  log.changes.filter(
    (change) =>
      !ITEM_FIELDS.has(change.field) &&
      !(isEmptyValue(change.oldValue) && isEmptyValue(change.newValue)) &&
      valueText(change.oldValue) !== valueText(change.newValue),
  );

/** A cart line as a log keeps it. */
const LogItem = z.object({
  id: z.string(),
  productId: z.string(),
  name: z.string().optional(),
  quantity: z.number(),
  unitPrice: z.number(),
  discount: z.number().optional(),
  description: z.string().nullish(),
  status: z.enum(['new', 'confirm', 'done']).optional(),
});

/** A line the cashier took off or lessened. */
const ItemAction = z.object({
  itemId: z.string(),
  productId: z.string(),
  productName: z.string().optional(),
  action: z.string(),
  beforeCount: z.number(),
  afterCount: z.number(),
});

const listOf = <T>(schema: z.ZodType<T>, value: unknown): T[] =>
  Array.isArray(value)
    ? value.flatMap((one) => {
        const parsed = schema.safeParse(one);

        return parsed.success ? [parsed.data] : [];
      })
    : [];

/** The cart's lines before and after, and what the cashier took off; none when they stayed. */
export const itemChanges = (log: OrderLog) => {
  const items = log.changes.find((change) => change.field === 'items');
  const actions = log.changes.find((change) => change.field === 'itemActions')?.newValue;

  if (!items) return null;

  return {
    before: listOf(LogItem, items.oldValue),
    after: listOf(LogItem, items.newValue),
    actions: listOf(ItemAction, actions),
  };
};

/** The total as money and the line count, before and after, on one line. */
export const changeSummary = (log: OrderLog, currency: string) => {
  const total = fieldChanges(log).find((change) => change.field === 'totalAmount');
  const items = itemChanges(log);
  const parts: string[] = [];

  if (total) {
    parts.push(
      isEmptyValue(total.oldValue)
        ? `Дүн ${formatValue(total.field, total.newValue, currency)}`
        : `Дүн ${formatValue(total.field, total.oldValue, currency)} → ${formatValue(total.field, total.newValue, currency)}`,
    );
  }

  if (items) parts.push(`Бараа ${items.before.length} → ${items.after.length}`);

  return parts.join(' · ');
};
