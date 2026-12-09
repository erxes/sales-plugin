import { ORPCError } from '@orpc/server';
import { and, asc, count, desc, eq, isNotNull, max, sql, sum } from 'drizzle-orm';
import { z } from 'zod';
import { EVENTS, permission } from '#/core.ts';
import { audit, publishEvent } from '#/db/core-functions.ts';
import { pos, posOrderLines, posOrders } from '#/db/schema/pos.ts';
import { PointOwner } from '#/modules/loyalty/schemas.ts';
import { payingPoints, payPointsFirst } from '#/modules/loyalty/scores/paying.ts';
import { programAmounts } from '#/modules/loyalty/scores/pointPayments.ts';
import { callsCore, reads, readsCore } from '#/orpc.ts';
import { columnsOf, CountedPage, CursorPage, found, Id } from '#/modules/shared.ts';
import { orderEntity } from './activity.ts';
import { orderConditions } from './filters.ts';
import { ProductSale, productSales } from './products.ts';
import { OrderFilters, paidTotal, Payments, PosOrder, PosOrderLine } from './schemas.ts';
import { OrderSummary, orderSummary, PERIODS, PeriodSummary, summaryByPeriod } from './summary.ts';

const view = permission('pos_order.view');
const one = found('order');
const orderColumns = columnsOf(posOrders);
const ShownOrder = PosOrder.extend({ posName: z.string() });

const Page = z.object({
  limit: z.int().min(1).max(100).default(30),
  offset: z.int().min(0).default(0),
});

/** Newest first; `nextCursor` is the id to pass for the next page. */
const list = reads(view)
  .route({
    summary: 'List POS orders, newest first, filtered by till, dates, cashier and status, paged',
  })
  .input(OrderFilters.extend({ cursor: Id.optional(), limit: Page.shape.limit }))
  .output(CursorPage(ShownOrder))
  .handler(async ({ input: { cursor, limit, ...filters }, context: { tx, member } }) => {
    const after = cursor
      ? sql`(${posOrders.createdAt}, ${posOrders.id}) < (select created_at, id from ${posOrders} where id = ${cursor})`
      : undefined;

    const rows = await tx
      .select({ ...orderColumns, posName: pos.name })
      .from(posOrders)
      .innerJoin(pos, eq(pos.id, posOrders.posId))
      .where(and(orderConditions(member, filters), after))
      .orderBy(desc(posOrders.createdAt), desc(posOrders.id))
      .limit(limit + 1);

    const items = rows.slice(0, limit);

    return { items, nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null };
  });

/** Count, amounts and each payment type's total of the matching orders. */
const summary = reads(view)
  .route({
    summary: 'Total the matching POS orders: count, amounts and each payment type, in minor units',
  })
  .input(OrderFilters)
  .output(OrderSummary)
  .handler(({ input, context: { tx, member } }) =>
    orderSummary(tx, orderConditions(member, input)),
  );

const summaryByPeriodProcedure = reads(view)
  .route({
    summary: "Total paid POS orders per day or hour of payment, in the server's time zone",
  })
  .input(OrderFilters.extend({ period: z.enum(PERIODS) }))
  .output(PeriodSummary)
  .handler(({ input: { period, ...filters }, context: { tx, member } }) =>
    summaryByPeriod(tx, orderConditions(member, filters), period),
  );

/** An order with its lines. */
const get = reads(view)
  .route({ summary: 'Get one POS order with its lines in order' })
  .input(z.object({ id: Id }))
  .output(ShownOrder.extend({ lines: z.array(PosOrderLine) }))
  .handler(async ({ input, context: { tx } }) => {
    const order = one(
      await tx
        .select({ ...orderColumns, posName: pos.name })
        .from(posOrders)
        .innerJoin(pos, eq(pos.id, posOrders.posId))
        .where(eq(posOrders.id, input.id)),
    );

    return {
      ...order,
      lines: await tx
        .select(columnsOf(posOrderLines))
        .from(posOrderLines)
        .where(eq(posOrderLines.orderId, order.id))
        .orderBy(asc(posOrderLines.order)),
    };
  });

/** Orders per buyer: how many and for how much, latest buyers first. */
const byBuyer = reads(view)
  .route({
    summary: 'List POS buyers with their order count and total spent, latest buyer first, paged',
  })
  .input(OrderFilters.extend(Page.shape))
  .output(
    CountedPage(
      PosOrder.pick({ buyerType: true, buyerId: true }).extend({
        orders: z.number(),
        totalAmount: z.number(),
        lastOrderAt: z.date().nullable(),
      }),
    ),
  )
  .handler(async ({ input: { limit, offset, ...filters }, context: { tx, member } }) => {
    const where = and(orderConditions(member, filters), isNotNull(posOrders.buyerId));

    const items = await tx
      .select({
        buyerType: posOrders.buyerType,
        buyerId: posOrders.buyerId,
        orders: count(posOrders.id),
        totalAmount: sum(posOrders.totalAmount).mapWith(Number),
        lastOrderAt: max(posOrders.createdAt),
      })
      .from(posOrders)
      .where(where)
      .groupBy(posOrders.buyerType, posOrders.buyerId)
      .orderBy(desc(max(posOrders.createdAt)), asc(posOrders.buyerId))
      .limit(limit)
      .offset(offset);

    const [total] = await tx
      .select({
        count: sql<number>`count(distinct (${posOrders.buyerType}, ${posOrders.buyerId}))::int`,
      })
      .from(posOrders)
      .where(where);

    return { items, totalCount: total?.count ?? 0 };
  });

/** Every line of the matching orders with its order's facts, newest first. */
const lines = reads(view)
  .route({
    summary: "List the matching POS orders' lines with their order's details, newest first, paged",
  })
  .input(OrderFilters.extend(Page.shape))
  .output(
    CountedPage(
      PosOrderLine.extend({
        ...PosOrder.pick({
          number: true,
          status: true,
          type: true,
          posId: true,
          userId: true,
          buyerType: true,
          buyerId: true,
          paidAt: true,
          currency: true,
        }).shape,
        posName: z.string(),
        orderedAt: z.date(),
      }),
    ),
  )
  .handler(async ({ input: { limit, offset, ...filters }, context: { tx, member } }) => {
    const where = orderConditions(member, filters);

    const items = await tx
      .select({
        ...columnsOf(posOrderLines),
        number: posOrders.number,
        status: posOrders.status,
        type: posOrders.type,
        posId: posOrders.posId,
        posName: pos.name,
        userId: posOrders.userId,
        buyerType: posOrders.buyerType,
        buyerId: posOrders.buyerId,
        paidAt: posOrders.paidAt,
        currency: posOrders.currency,
        orderedAt: posOrders.createdAt,
      })
      .from(posOrderLines)
      .innerJoin(posOrders, eq(posOrders.id, posOrderLines.orderId))
      .innerJoin(pos, eq(pos.id, posOrders.posId))
      .where(where)
      .orderBy(desc(posOrders.createdAt), asc(posOrderLines.order), asc(posOrderLines.id))
      .limit(limit)
      .offset(offset);

    const [total] = await tx
      .select({ count: count(posOrderLines.id) })
      .from(posOrderLines)
      .innerJoin(posOrders, eq(posOrders.id, posOrderLines.orderId))
      .where(where);

    return { items, totalCount: total?.count ?? 0 };
  });

/** Quantity and amount sold per product, with hours of the day. */
const products = readsCore(view)
  .route({
    summary: 'List sales per product in the matching POS orders: quantity, amount, by hour, paged',
  })
  .input(
    OrderFilters.extend({
      categoryId: Id.optional(),
      productSearch: z.string().trim().max(200).optional(),
      ...Page.shape,
    }),
  )
  .output(CountedPage(ProductSale))
  .handler(({ input, context: { member, inOrg } }) => productSales(member, inOrg, input));

/** Money each programme's points pay among an order's paid amounts. */
const pointsByProgram = (paid: Payments['paidAmounts']) =>
  programAmounts(paid.map(({ type, amount }) => [type, amount] as const));

/**
 * Records how a paid order was really paid; the parts must add up to its total. Points it pays
 * with stand in core before it saves, so payments core refuses never save; what it earns
 * follows in a job.
 */
const changePayments = callsCore(permission('pos_order.change_payments'))
  .route({
    summary: 'Change how a paid POS order was paid; the parts must add up to its total',
  })
  .input(Payments.extend({ id: Id }))
  .output(PosOrder)
  .handler(({ input: { id, ...payments }, context: { member, inOrg } }) => {
    const target = { targetType: 'pos_order' as const, targetId: id };

    return payingPoints(member.orgId, target, (guarded) =>
      inOrg(async (tx) => {
        const order = one(
          await tx.select(orderColumns).from(posOrders).where(eq(posOrders.id, id)).for('update'),
        );

        if (order.status === 'return') {
          throw new ORPCError('CONFLICT', { message: 'This order was returned' });
        }

        if (paidTotal(payments) !== order.totalAmount) {
          throw new ORPCError('BAD_REQUEST', {
            message: `The payments add up to ${paidTotal(payments)}, not the order's ${order.totalAmount}`,
          });
        }

        // The buyer, a customer or company, pays more with their own points, as a deal's does.
        // What a buyer core deleted since paid stays paid.
        const before = pointsByProgram(order.paidAmounts);

        const paysMore = [...pointsByProgram(payments.paidAmounts)].some(
          ([programId, amount]) => amount > (before.get(programId) ?? 0),
        );

        const buyer = PointOwner.safeParse({ ownerType: order.buyerType, ownerId: order.buyerId });

        if (paysMore && !buyer.success) {
          throw new ORPCError('BAD_REQUEST', {
            message: 'Attach a customer or company to pay with points',
          });
        }

        const updated = one(
          await tx
            .update(posOrders)
            .set(payments)
            .where(eq(posOrders.id, id))
            .returning(orderColumns),
        );

        await publishEvent(tx, {
          ...orderEntity(id),
          type: EVENTS.posOrderPaymentsChanged,
          payload: {
            orderId: id,
            number: order.number,
            cashAmount: payments.cashAmount,
            mobileAmount: payments.mobileAmount,
            totalAmount: order.totalAmount,
          },
          summary: `Payments of POS order ${order.number} changed`,
          actorUserId: member.userId,
          agentKeyId: member.agentKeyId,
        });
        await audit(tx, member.userId, {
          action: 'pos_order.payments_changed',
          targetType: 'pos_order',
          targetId: id,
          label: order.number,
          changes: {
            before: {
              cashAmount: order.cashAmount,
              mobileAmount: order.mobileAmount,
              paidAmounts: order.paidAmounts,
            },
            after: payments,
          },
        });

        await payPointsFirst(tx, member.orgId, target, guarded);

        return updated;
      }),
    );
  });

export const posOrderProcedures = {
  list,
  summary,
  summaryByPeriod: summaryByPeriodProcedure,
  get,
  byBuyer,
  lines,
  products,
  changePayments,
};
