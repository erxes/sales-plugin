import { ORPCError } from '@orpc/server';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { dealLines, type deals } from '#/db/schema/deals.ts';
import type { stages } from '#/db/schema/pipelines.ts';
import { dealRates } from '#/db/schema/rates.ts';
import { callsCore } from '#/orpc.ts';
import { assertStageAllows } from '#/modules/pipelines/visibility.ts';
import { Id } from '#/modules/shared.ts';
import { publishRates } from './activity.ts';
import { activeRate, orgDay } from './catalog.ts';
import { dealFor } from './deals.service.ts';
import { followLines } from './follow-lines.ts';
import { lockDeal, refreshTotals } from './lines.service.ts';
import { DealRate, RATE_KEY, rateRows, ratesOf, type TakenRate } from './rates.service.ts';

// The day's exchange rates a deal takes from core: for a currency its lines and payments reach
// first, and again when a member asks for today's.

/**
 * Today's rate in the organisation of each currency against the deal's `base`, refused, naming
 * the day and Settings › Exchange rates, when core has none. Call before the transaction opens.
 */
export const todaysRates = async (
  orgId: string,
  base: string,
  currencies: string[],
): Promise<TakenRate[]> => {
  const wanted = [...new Set(currencies)].filter((currency) => currency !== base);

  if (!wanted.length) return [];

  const day = await orgDay(orgId);

  return Promise.all(
    wanted.map(async (currency) => {
      const found = await activeRate(orgId, day, currency, base);

      if (found && found.mainCurrency === base) {
        return { currency, rate: found.rate, rateDate: found.date, baseCurrency: base };
      }

      // Core may hold the pair the other way round (a USD deal in an MNT organisation: 1 USD is
      // worth ₮3,455), so a ₮ line takes its inverse.
      const inverse = await activeRate(orgId, day, base, currency);

      if (inverse && inverse.mainCurrency === currency && inverse.rate > 0) {
        return { currency, rate: 1 / inverse.rate, rateDate: inverse.date, baseCurrency: base };
      }

      throw new ORPCError('BAD_REQUEST', {
        message: `No ${currency} rate against ${base} on or before ${day}: add one in Settings › Exchange rates`,
      });
    }),
  );
};

/** Today's rates for the currencies among `currencies` the deal holds no rate for yet. */
export const ratesToTake = async (
  orgId: string,
  deal: Pick<typeof deals.$inferSelect, 'id' | 'currency'>,
  currencies: string[],
) => {
  const others = currencies.filter((currency) => currency !== deal.currency);

  if (!others.length) return [];

  const held = new Set(
    (await withOrg(orgId, (tx) => ratesOf(tx, deal.id))).map((rate) => rate.currency),
  );

  return todaysRates(
    orgId,
    deal.currency,
    others.filter((currency) => !held.has(currency)),
  );
};

type Stage = typeof stages.$inferSelect;

/** A won or lost deal keeps the rates it was sold at. */
const assertOpen = (stage: Stage) => {
  if (stage.probability === 'won' || stage.probability === 'lost') {
    throw new ORPCError('BAD_REQUEST', {
      message: `The deal is ${stage.probability}: it keeps the exchange rates it was sold at`,
    });
  }
};

/** The other currencies the deal's lines and payments are in. */
const otherCurrencies = async (tx: Tx, deal: typeof deals.$inferSelect) => {
  const lines = await tx
    .selectDistinct({ currency: dealLines.currency })
    .from(dealLines)
    .where(eq(dealLines.dealId, deal.id));

  return [
    ...lines.map((line) => line.currency),
    ...deal.foreignPayments.map((payment) => payment.currency),
  ].filter((currency) => currency !== deal.currency);
};

/**
 * "Use today's rate": the organisation's rate today for each other currency the deal's lines and
 * payments are in, while the deal is open. Its lines and payments in them follow, and so do the
 * points it earns.
 */
const refresh = callsCore(permission('deal.change_prices'))
  .route({
    summary: "Use today's exchange rates on an open deal for its other currencies; totals follow",
  })
  .input(z.object({ dealId: Id }))
  .output(z.array(DealRate))
  .handler(async ({ input, context: { member, inOrg } }) => {
    const { deal, stage, currencies } = await withOrg(member.orgId, async (tx) => {
      const found = await dealFor(tx, member, input.dealId);

      return { ...found, currencies: await otherCurrencies(tx, found.deal) };
    });

    assertOpen(stage);

    if (!currencies.length) {
      throw new ORPCError('BAD_REQUEST', {
        message: 'The deal has no products or payments in another currency',
      });
    }

    const rates = await todaysRates(member.orgId, deal.currency, currencies);

    await inOrg(async (tx) => {
      await lockDeal(tx, deal.id);

      const { deal: current, stage: now } = await dealFor(tx, member, deal.id);

      assertStageAllows(member, now.canEditMemberIds, 'edit deals in');
      assertOpen(now);

      const before = await ratesOf(tx, deal.id);

      await tx
        .insert(dealRates)
        .values(rateRows(member, deal.id, rates))
        .onConflictDoUpdate({
          target: RATE_KEY,
          set: {
            rate: sql`excluded.rate`,
            rateDate: sql`excluded.rate_date`,
            baseCurrency: sql`excluded.base_currency`,
            updatedBy: member.userId,
            updatedAt: sql`clock_timestamp()`,
          },
        });

      await refreshTotals(tx, deal.id);
      await publishRates(tx, member, current, before, rates);
    });

    await followLines(member.orgId, deal.id, member);

    return withOrg(member.orgId, (tx) => ratesOf(tx, deal.id));
  });

export const rateProcedures = { refresh };
