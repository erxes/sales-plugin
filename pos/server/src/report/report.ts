import { ORPCError } from '@orpc/server';
import { and, eq, gte, inArray, isNotNull, lte, ne } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '#/db/client.ts';
import { orderItems, orders } from '#/db/schema.ts';
import { tillProcedure } from '#/orders/orders.ts';
import { permissions } from '#/orders/screens.ts';
import type { Till } from '#/orders/save.ts';

/** Admins see the report; cashiers when the POS's permissions let them. */
const mayReport = (till: Till) =>
  till.config.pos.adminIds.includes(till.userId) ||
  (till.config.pos.cashierIds.includes(till.userId) && permissions(till.config).cashiers.seeReport);

const add = (totals: Map<string, number>, key: string, amount: number) => {
  if (amount) totals.set(key, (totals.get(key) ?? 0) + amount);
};

/**
 * The day's sales per cashier, as the old daily report: paid orders in the range, their payments
 * by type and the products sold.
 */
const daily = tillProcedure
  .input(
    z.object({
      from: z.coerce.date(),
      to: z.coerce.date(),
      userIds: z.array(z.string()).max(100).default([]),
    }),
  )
  .handler(async ({ context: { till }, input }) => {
    if (!mayReport(till))
      throw new ORPCError('FORBIDDEN', { message: 'Тайлан харах эрхгүй байна' });

    const paid = await db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.posId, till.posId),
          isNotNull(orders.paidAt),
          ne(orders.status, 'return'),
          gte(orders.paidAt, input.from),
          lte(orders.paidAt, input.to),
          input.userIds.length ? inArray(orders.userId, input.userIds) : undefined,
        ),
      );

    const items = paid.length
      ? await db
          .select()
          .from(orderItems)
          .where(
            inArray(
              orderItems.orderId,
              paid.map((order) => order.id),
            ),
          )
      : [];

    const users = [...new Set(paid.map((order) => order.userId ?? ''))];

    return users.map((userId) => {
      const own = paid.filter((order) => (order.userId ?? '') === userId);
      const ids = new Set(own.map((order) => order.id));
      const amounts = new Map<string, number>();
      const products = new Map<string, { name: string; quantity: number; amount: number }>();

      for (const order of own) {
        add(amounts, 'total', order.totalAmount);
        add(amounts, 'cash', order.cashAmount);
        add(amounts, 'mobile', order.mobileAmount);

        for (const one of order.paidAmounts) add(amounts, one.type, one.amount);
      }

      for (const item of items.filter((line) => ids.has(line.orderId))) {
        const sold = products.get(item.productId) ?? { name: item.name, quantity: 0, amount: 0 };

        products.set(item.productId, {
          name: item.name,
          quantity: sold.quantity + item.quantity,
          amount: sold.amount + Math.round(item.quantity * item.unitPrice),
        });
      }

      return {
        userId,
        count: own.length,
        amounts: [...amounts].map(([type, amount]) => ({ type, amount })),
        products: [...products].map(([productId, sold]) => ({ productId, ...sold })),
      };
    });
  });

export const reportProcedures = { daily };
