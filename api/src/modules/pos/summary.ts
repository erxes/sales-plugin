import { type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '#/config.ts';
import type { Tx } from '#/db/client.ts';
import { pos, posOrders } from '#/db/schema/pos.ts';

// Order totals for the summary pages: count, the order amounts, and what was
// paid by each payment type the POS defines.

const totals = sql`count(*)::int as "count",
  coalesce(sum(${posOrders.totalAmount}), 0)::bigint as "totalAmount",
  coalesce(sum(${posOrders.cashAmount}), 0)::bigint as "cashAmount",
  coalesce(sum(${posOrders.mobileAmount}), 0)::bigint as "mobileAmount"`;

const paidByType = sql`cross join lateral jsonb_to_recordset(${posOrders.paidAmounts}) as paid(type text, amount bigint)`;

const Amounts = {
  count: z.number(),
  totalAmount: z.number(),
  cashAmount: z.number(),
  mobileAmount: z.number(),
};

export const OrderSummary = z.object({
  ...Amounts,
  paidAmounts: z.array(z.object({ type: z.string(), title: z.string(), amount: z.number() })),
});

export const PeriodSummary = z.object({
  types: z.record(z.string(), z.string()),
  periods: z.array(
    z.object({ period: z.string(), ...Amounts, paidAmounts: z.record(z.string(), z.number()) }),
  ),
});

type Totals = {
  count: number;
  totalAmount: string;
  cashAmount: string;
  mobileAmount: string;
};

const amounts = (row: Totals) => ({
  count: row.count,
  totalAmount: Number(row.totalAmount),
  cashAmount: Number(row.cashAmount),
  mobileAmount: Number(row.mobileAmount),
});

/** Each payment type's title, from the POS that define it. */
const paymentTitles = async (tx: Tx) => {
  const rows = await tx.select({ paymentTypes: pos.paymentTypes }).from(pos);
  const titles: Record<string, string> = {};

  for (const { paymentTypes } of rows) {
    for (const { type, title } of paymentTypes) titles[type] ??= title;
  }

  return titles;
};

export const orderSummary = async (tx: Tx, where: SQL | undefined) => {
  const filter = where ? sql`where ${where}` : sql``;
  const [main] = (await tx.execute<Totals>(sql`select ${totals} from ${posOrders} ${filter}`)).rows;

  const byType = await tx.execute<{ type: string; amount: string }>(
    sql`select paid.type, sum(paid.amount)::bigint as amount
        from ${posOrders} ${paidByType} ${filter} group by 1 order by 1`,
  );

  const titles = await paymentTitles(tx);

  return {
    ...amounts(main ?? { count: 0, totalAmount: '0', cashAmount: '0', mobileAmount: '0' }),
    paidAmounts: byType.rows.map((row) => ({
      type: row.type,
      title: titles[row.type] ?? row.type,
      amount: Number(row.amount),
    })),
  };
};

export const PERIODS = ['day', 'hour'] as const;

const FORMATS = { day: 'YYYY-MM-DD', hour: 'YYYY-MM-DD HH24' } as const;

/** The summary per day or hour of payment, in the API's time zone; paid orders only. */
export const summaryByPeriod = async (
  tx: Tx,
  where: SQL | undefined,
  period: (typeof PERIODS)[number],
) => {
  const filter = sql`where ${posOrders.paidAt} is not null ${where ? sql`and ${where}` : sql``}`;
  const key = sql`to_char(${posOrders.paidAt} at time zone ${config.timeZone}, ${FORMATS[period]})`;

  const main = await tx.execute<Totals & { period: string }>(
    sql`select ${key} as period, ${totals} from ${posOrders} ${filter} group by 1 order by 1`,
  );

  const byType = await tx.execute<{ period: string; type: string; amount: string }>(
    sql`select ${key} as period, paid.type, sum(paid.amount)::bigint as amount
        from ${posOrders} ${paidByType} ${filter} group by 1, 2`,
  );

  const titles = await paymentTitles(tx);
  const types: Record<string, string> = {};

  for (const row of byType.rows) types[row.type] = titles[row.type] ?? row.type;

  return {
    /** Payment type → title, the extra columns `periods` carry in `paidAmounts`. */
    types,
    periods: main.rows.map((row) => ({
      period: row.period,
      ...amounts(row),
      paidAmounts: Object.fromEntries(
        byType.rows
          .filter((paid) => paid.period === row.period)
          .map((paid) => [paid.type, Number(paid.amount)]),
      ),
    })),
  };
};
