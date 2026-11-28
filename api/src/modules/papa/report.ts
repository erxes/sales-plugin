import { ORPCError } from '@orpc/server';
import { and, eq, gte, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '#/config.ts';
import type { Tx } from '#/db/client.ts';
import { papaDeliveries } from '#/db/schema/papa.ts';
import { pos, posOrders } from '#/db/schema/pos.ts';
import { Id } from '#/modules/shared.ts';
import { buyerFee } from './fees.ts';
import { DELIVERED } from './mapping.ts';

// Papa deliveries by the day or month they were sent, in the organisation's time zone: how
// many were sent, delivered, cancelled by the store and failed (Papa cancelled, or no driver),
// the delivered orders' amounts, the delivery fees their buyers paid, and Papa's fees for them.

const FORMATS = { day: 'YYYY-MM-DD', month: 'YYYY-MM' } as const;

const DAY_MS = 24 * 60 * 60_000;

// A daily report longer than a year no longer reads as a table.
const MAX_DAYS = 366;

/** Left out, the range is the last 31 days by day, or the last 12 months by month. */
export const ReportInput = z.object({
  posId: Id.optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  interval: z.enum(['day', 'month']).default('day'),
});

const DEFAULT_DAYS = { day: 31, month: 366 } as const;

/** The input's range, or the default one up to now. */
const rangeOf = (input: z.output<typeof ReportInput>) => {
  const to = input.to ?? new Date();
  const from = input.from ?? new Date(to.getTime() - DEFAULT_DAYS[input.interval] * DAY_MS);

  return { from, to };
};

const Counts = {
  sent: z.number(),
  delivered: z.number(),
  cancelled: z.number(),
  failed: z.number(),
  inProgress: z.number(),
  revenue: z.number(),
  buyerFees: z.number(),
  papaCost: z.number(),
};

const Row = z.object({ period: z.string(), ...Counts });

export const Report = z.object({ rows: z.array(Row), totals: z.object(Counts) });

const Raw = z.object({
  period: z.string(),
  sent: z.coerce.number(),
  delivered: z.coerce.number(),
  cancelled: z.coerce.number(),
  failed: z.coerce.number(),
  revenue: z.coerce.number(),
  buyerFees: z.coerce.number(),
  papaCost: z.coerce.number(),
});

const statusIn = (statuses: string[]) => inArray(papaDeliveries.status, statuses);

const countWhere = (condition: ReturnType<typeof statusIn>) =>
  sql<number>`count(*) filter (where ${condition})::int`;

const sumWhere = (value: unknown, condition: ReturnType<typeof statusIn>) =>
  sql<number>`coalesce(sum(${value}) filter (where ${condition}), 0)::bigint`;

export const deliveryReport = async (tx: Tx, input: z.output<typeof ReportInput>) => {
  const { from, to } = rangeOf(input);

  if (to <= from) {
    throw new ORPCError('BAD_REQUEST', { message: 'The end must come after the start' });
  }

  if (input.interval === 'day' && to.getTime() - from.getTime() > MAX_DAYS * DAY_MS) {
    throw new ORPCError('BAD_REQUEST', {
      message: 'A daily report covers a year at most; report by month',
    });
  }

  const period = sql<string>`to_char(${papaDeliveries.sentAt} at time zone ${config.timeZone}, ${FORMATS[input.interval]})`;
  const delivered = statusIn(DELIVERED);

  const raw = await tx
    .select({
      period,
      sent: sql<number>`count(*)::int`,
      delivered: countWhere(delivered),
      cancelled: countWhere(statusIn(['USER_CANCELLED'])),
      failed: countWhere(statusIn(['CANCELLED', 'EXPIRED'])),
      revenue: sumWhere(posOrders.totalAmount, delivered),
      buyerFees: sumWhere(buyerFee, delivered),
      papaCost: sumWhere(papaDeliveries.price, delivered),
    })
    .from(papaDeliveries)
    .innerJoin(posOrders, eq(posOrders.id, papaDeliveries.orderId))
    .innerJoin(pos, eq(pos.id, papaDeliveries.posId))
    .where(
      and(
        isNotNull(papaDeliveries.papaOrderId),
        gte(papaDeliveries.sentAt, from),
        lt(papaDeliveries.sentAt, to),
        input.posId ? eq(papaDeliveries.posId, input.posId) : undefined,
      ),
    )
    // By position: the period's bound parameters differ in each clause, so Postgres can't
    // match the expression itself.
    .groupBy(sql`1`)
    .orderBy(sql`1`);

  const rows = z
    .array(Raw)
    .parse(raw)
    .map((row) => ({
      ...row,
      inProgress: Math.max(row.sent - row.delivered - row.cancelled - row.failed, 0),
    }));

  const totals = rows.reduce(
    (sum, row) => ({
      sent: sum.sent + row.sent,
      delivered: sum.delivered + row.delivered,
      cancelled: sum.cancelled + row.cancelled,
      failed: sum.failed + row.failed,
      inProgress: sum.inProgress + row.inProgress,
      revenue: sum.revenue + row.revenue,
      buyerFees: sum.buyerFees + row.buyerFees,
      papaCost: sum.papaCost + row.papaCost,
    }),
    {
      sent: 0,
      delivered: 0,
      cancelled: 0,
      failed: 0,
      inProgress: 0,
      revenue: 0,
      buyerFees: 0,
      papaCost: 0,
    },
  );

  return { rows, totals };
};
