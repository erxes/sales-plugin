import { foreignKey, index, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { createdAt, id, orgId, quantity } from '../columns.ts';
import { table } from '../table.ts';
import { pos, posOrders } from './pos.ts';

/**
 * Goods a POS order left below 0 in core: its till sold while core could not be reached, and
 * core took the order's document later. The POS's managers see it on its orders page until one
 * of them dismisses it; the sale stands.
 */
export const posStockShortfalls = table(
  'pos_stock_shortfalls',
  {
    id: id(),
    orgId: orgId(),
    posId: text().notNull(),
    orderId: text().notNull(),
    /** Core's product, and its name on the order. */
    productId: text().notNull(),
    name: text().notNull(),
    /** The place in core the goods left: a branch, a department, both or neither. */
    branchId: text(),
    departmentId: text(),
    /** How far below 0 core's stock went there, in the product's base unit. */
    short: quantity().notNull(),
    createdAt: createdAt(),
    dismissedAt: timestamp({ withTimezone: true }),
    dismissedBy: text(),
  },
  (t) => [
    uniqueIndex('sales_pos_stock_shortfalls_order_product_key').on(t.orgId, t.orderId, t.productId),
    index('sales_pos_stock_shortfalls_org_pos_idx').on(t.orgId, t.posId, t.createdAt),
    foreignKey({
      columns: [t.orgId, t.posId],
      foreignColumns: [pos.orgId, pos.id],
      name: 'sales_pos_stock_shortfalls_pos_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.orgId, t.orderId],
      foreignColumns: [posOrders.orgId, posOrders.id],
      name: 'sales_pos_stock_shortfalls_order_fk',
    }).onDelete('cascade'),
  ],
);
