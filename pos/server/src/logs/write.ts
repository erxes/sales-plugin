import { randomUUID } from 'node:crypto';
import type { Tx } from '#/db/client.ts';
import { type LOG_ACTIONS, type LOG_SOURCES, orderLogs } from '#/db/schema.ts';
import type { OrderDetail } from '#/orders/queries.ts';
import type { LogChange, LogItem } from './shapes.ts';

// Who changed an order, a cart or a cash-up, and what: written in the change's own transaction.

/** The order fields a log compares; the lines are compared as a whole. */
const ORDER_FIELDS = [
  'type',
  'status',
  'slotCode',
  'description',
  'isPre',
  'dueAt',
  'buyerName',
  'totalAmount',
  'directDiscount',
  'directIsAmount',
  'couponCode',
  'billType',
  'registerNumber',
  'returnInfo',
] as const satisfies (keyof OrderDetail)[];

const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

/** The order's sold lines as a log keeps them: the cashier's, not the ones the hub adds. */
const itemsOf = (order: OrderDetail | null): LogItem[] =>
  (order?.items ?? [])
    .filter((item) => !item.isPackage && !item.isBonus)
    .map(({ id, productId, name, quantity, unitPrice, discount, description, status }) => ({
      id,
      productId,
      name,
      quantity,
      unitPrice,
      discount,
      description,
      status,
    }));

/** What differs between two states of an order: none before it was made, none once deleted. */
export const orderChanges = (before: OrderDetail | null, after: OrderDetail | null) => {
  const fields: LogChange[] = ORDER_FIELDS.flatMap((field) => {
    const oldValue = before?.[field] ?? null;
    const newValue = after?.[field] ?? null;

    return same(oldValue, newValue) ? [] : [{ field, oldValue, newValue }];
  });

  const oldItems = itemsOf(before);
  const newItems = itemsOf(after);

  return same(oldItems, newItems)
    ? fields
    : [...fields, { field: 'items', oldValue: oldItems, newValue: newItems }];
};

/** The lines a cart change took off or lessened. */
export const itemActions = (before: LogItem[], after: LogItem[]) =>
  before.flatMap((item) => {
    const kept = after.find((one) => one.id === item.id);

    if (kept && kept.quantity >= item.quantity) return [];

    return [
      {
        itemId: item.id,
        productId: item.productId,
        productName: item.name,
        action: kept ? 'reduced' : 'removed',
        beforeCount: item.quantity,
        afterCount: kept?.quantity ?? 0,
      },
    ];
  });

export interface Log {
  posId: string;
  source: (typeof LOG_SOURCES)[number];
  action: (typeof LOG_ACTIONS)[number];
  userId: string;
  changes: LogChange[];
  id?: string;
  orderId?: string | null;
  orderNumber?: string | null;
  coverId?: string | null;
  cartId?: string | null;
  occurredAt?: Date;
}

/** Writes a change, once: a log sent again with its id records nothing more. */
export const writeLog = (tx: Tx, { id, occurredAt, ...log }: Log) =>
  tx
    .insert(orderLogs)
    .values({ ...log, id: id ?? randomUUID(), occurredAt: occurredAt ?? new Date() })
    .onConflictDoNothing();

/** Logs an order saved, cancelled or returned, when anything changed. */
export const logOrder = async (
  tx: Tx,
  change: Pick<Log, 'posId' | 'userId' | 'action'> & {
    before: OrderDetail | null;
    after: OrderDetail | null;
  },
) => {
  const changes = orderChanges(change.before, change.after);
  const order = change.after ?? change.before;

  if (!changes.length || !order) return;

  await writeLog(tx, {
    posId: change.posId,
    userId: change.userId,
    action: change.action,
    source: 'order',
    orderId: order.id,
    orderNumber: order.number,
    changes,
  });
};
