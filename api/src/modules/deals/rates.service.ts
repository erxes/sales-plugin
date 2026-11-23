import type { PluginMember } from '@erxes/plugin-sdk';
import { asc, eq } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import type { Tx } from '#/db/client.ts';
import { dealLines, deals, type ForeignPayment } from '#/db/schema/deals.ts';
import { dealRates } from '#/db/schema/rates.ts';
import { columnsOf } from '#/modules/shared.ts';
import { inBase } from '#/money.ts';

// The rates a deal holds for its other currencies, and what its lines and payments in them come
// to in its own. No calls to core here: `rates.ts` takes the day's rates from it.

export const DealRate = createSelectSchema(dealRates).omit({ orgId: true });

/** A rate as the deal takes it from core. */
export type TakenRate = Pick<
  typeof dealRates.$inferInsert,
  'currency' | 'rate' | 'rateDate' | 'baseCurrency'
>;

type HeldRate = Pick<typeof dealRates.$inferSelect, 'currency' | 'rate'>;

/** The deal's rates, a currency each. */
export const ratesOf = (tx: Tx, dealId: string) =>
  tx
    .select(columnsOf(dealRates))
    .from(dealRates)
    .where(eq(dealRates.dealId, dealId))
    .orderBy(asc(dealRates.currency));

/** The deal's rates' row key: one per currency. */
export const RATE_KEY = [dealRates.orgId, dealRates.dealId, dealRates.currency];

/** Rows for `rates` on the deal, as `member` takes them; another deal's rows give only their rates. */
export const rateRows = (member: PluginMember, dealId: string, rates: TakenRate[]) =>
  rates.map(({ currency, rate, rateDate, baseCurrency }) => ({
    currency,
    rate,
    rateDate,
    baseCurrency,
    orgId: member.orgId,
    dealId,
    createdBy: member.userId,
  }));

/** Keeps each of `rates` unless the deal holds one for its currency already: the first stays. */
export const keepRates = async (
  tx: Tx,
  member: PluginMember,
  dealId: string,
  rates: TakenRate[],
) => {
  if (!rates.length) return;

  await tx
    .insert(dealRates)
    .values(rateRows(member, dealId, rates))
    .onConflictDoNothing({ target: RATE_KEY });
};

/**
 * Each line's `baseAmount` from its amount: itself in the deal's currency, else at the deal's
 * rate for the line's, else null. `refreshTotals` runs it before adding them up.
 */
export const restateBaseAmounts = async (tx: Tx, dealId: string) => {
  const [deal] = await tx
    .select({ currency: deals.currency })
    .from(deals)
    .where(eq(deals.id, dealId));

  if (!deal) return;

  const rates = await ratesOf(tx, dealId);

  const lines = await tx
    .select({
      id: dealLines.id,
      currency: dealLines.currency,
      amount: dealLines.amount,
      baseAmount: dealLines.baseAmount,
    })
    .from(dealLines)
    .where(eq(dealLines.dealId, dealId));

  const changed = lines.flatMap((line) => {
    const baseAmount = inBase(line.amount, line.currency, deal.currency, rates);

    return baseAmount === line.baseAmount ? [] : [{ id: line.id, baseAmount }];
  });

  // One at a time: the transaction holds one connection.
  await changed.reduce<Promise<unknown>>(
    (previous, { id, baseAmount }) =>
      previous.then(() => tx.update(dealLines).set({ baseAmount }).where(eq(dealLines.id, id))),
    Promise.resolve(),
  );
};

/**
 * What the deal's payments in other currencies come to in its own, at its rates; a payment in a
 * currency it holds no rate for counts nothing.
 */
export const foreignPaid = (
  deal: { currency: string; foreignPayments: ForeignPayment[] },
  rates: HeldRate[],
) =>
  deal.foreignPayments.reduce(
    (sum, payment) => sum + (inBase(payment.amount, payment.currency, deal.currency, rates) ?? 0),
    0,
  );
