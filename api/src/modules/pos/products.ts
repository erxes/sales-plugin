import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { PluginMember } from '@erxes/plugin-sdk';
import { config } from '#/config.ts';
import type { Tx } from '#/db/client.ts';
import { posOrderLines, posOrders } from '#/db/schema/pos.ts';
import { lookupProducts, withSubcategories } from '#/modules/deals/catalog.ts';
import { orderConditions } from './filters.ts';
import type { OrderFilters } from './schemas.ts';

export const ProductSale = z.object({
  productId: z.string(),
  name: z.string(),
  quantity: z.number(),
  amount: z.number(),
  /** Quantity sold by hour of the day. */
  byHour: z.record(z.number(), z.number()),
  code: z.string().nullable(),
  unit: z.string().nullable(),
  categoryId: z.string().nullable(),
});

interface SalesQuery extends OrderFilters {
  categoryId?: string;
  /** Product name or code. */
  productSearch?: string;
  limit: number;
  offset: number;
}

const hourOfSale = sql<number>`extract(hour from coalesce(${posOrders.paidAt}, ${posOrders.createdAt}) at time zone ${config.timeZone})::int`;

/** Quantity and amount sold per product and hour of the day. */
const salesByHour = (tx: Tx, member: PluginMember, filters: OrderFilters) =>
  tx
    .select({
      productId: posOrderLines.productId,
      name: sql<string>`max(${posOrderLines.name})`,
      hour: hourOfSale,
      quantity: sql<number>`sum(${posOrderLines.quantity})`.mapWith(Number),
      amount: sql<number>`sum(${posOrderLines.amount})`.mapWith(Number),
    })
    .from(posOrderLines)
    .innerJoin(posOrders, eq(posOrders.id, posOrderLines.orderId))
    .where(orderConditions(member, filters))
    .groupBy(posOrderLines.productId, sql`3`);

type Sale = Awaited<ReturnType<typeof salesByHour>>[number];

const byProduct = (rows: Sale[]) => {
  const products = new Map<
    string,
    { name: string; quantity: number; amount: number; byHour: Record<number, number> }
  >();

  for (const row of rows) {
    const product = products.get(row.productId) ?? {
      name: row.name,
      quantity: 0,
      amount: 0,
      byHour: {},
    };

    product.quantity += row.quantity;
    product.amount += row.amount;
    product.byHour[row.hour] = (product.byHour[row.hour] ?? 0) + row.quantity;
    products.set(row.productId, product);
  }

  return products;
};

/**
 * What each product sold in the matching orders, best sellers first, with core's
 * code, unit and category. Reads the plugin's rows first, then asks core.
 */
export const productSales = async (
  member: PluginMember,
  inOrg: <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>,
  { categoryId, productSearch, limit, offset, ...filters }: SalesQuery,
) => {
  const sold = byProduct(await inOrg((tx) => salesByHour(tx, member, filters)));
  const catalog = await lookupProducts(member.orgId, [...sold.keys()]);

  const categories = categoryId
    ? new Set(await withSubcategories(member.orgId, [categoryId]))
    : null;

  const needle = productSearch?.toLowerCase();

  const rows = [...sold.entries()]
    .map(([productId, sale]) => {
      const product = catalog.get(productId);

      return {
        productId,
        ...sale,
        name: product?.name ?? sale.name,
        code: product?.code ?? null,
        unit: product?.unit ?? null,
        categoryId: product?.categoryId ?? null,
      };
    })
    .filter(
      (row) =>
        (!categories || (row.categoryId !== null && categories.has(row.categoryId))) &&
        (!needle ||
          row.name.toLowerCase().includes(needle) ||
          Boolean(row.code?.toLowerCase().includes(needle))),
    )
    .toSorted((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));

  return { totalCount: rows.length, items: rows.slice(offset, offset + limit) };
};
