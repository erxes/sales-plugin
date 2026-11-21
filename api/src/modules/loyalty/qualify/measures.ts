import { and, eq, gt, inArray, isNotNull, ne, type SQL, sql } from 'drizzle-orm';
import { type PgColumn, union } from 'drizzle-orm/pg-core';
import type { Tx } from '#/db/client.ts';
import { deals, dealStageChanges } from '#/db/schema/deals.ts';
import { loyaltyAccounts, loyaltyEntries } from '#/db/schema/loyalty.ts';
import { stages } from '#/db/schema/pipelines.ts';
import { posOrders } from '#/db/schema/pos.ts';
import { walletPaymentType } from '../scores/pointPayments.ts';
import type { Wallet } from '../schemas.ts';
import { standing } from '../targets.ts';
import { NOTHING, type Reached, type Span, type TierWindow, widest } from './window.ts';

// What owners reached in a window, a batch of owners per query, summed in SQL by the rules
// earning follows (`scores/purchases.ts`, `scores/pointPayments.ts`):
// - a deal is its customer's; it counts while it stands in a won stage, from the last time it
//   was won (its stage history; for a deal won before that history began, when it entered
//   its stage);
// - a POS order is its buyer's; it counts from when it was paid, unless it was returned;
// - what a purchase spent is its total in its own currency, less what points paid, never
//   below zero; lines and payments in other currencies count as earning counts them: not at all;
// - earned points are the wallet's standing `add` entries, dated by their first earning.

/** A wallet whose tiers follow a measure: whose purchases it counts, and how. */
export type Measured = Pick<Wallet, 'id' | 'ownerType'> & {
  tierMeasure: NonNullable<Wallet['tierMeasure']>;
};

/** Payment types paying with points start with it (`loyalty_<walletId>`). */
const POINT_PAYMENT = walletPaymentType('');

const wonAt = sql`coalesce((
  select max(${dealStageChanges.createdAt}) from ${dealStageChanges}
  where ${dealStageChanges.dealId} = ${deals.id} and ${dealStageChanges.probability} = 'won'
), ${deals.stageChangedAt})`;

const dealPaid = sql`greatest(0, ${deals.totalAmount} - coalesce((
  select sum(paid.value::numeric) from jsonb_each_text(${deals.payments}) as paid
  where starts_with(paid.key, ${POINT_PAYMENT}) and length(paid.key) > ${POINT_PAYMENT.length}
), 0))`;

const orderPaid = sql`greatest(0, ${posOrders.totalAmount} - coalesce((
  select sum((paid ->> 'amount')::numeric) from jsonb_array_elements(${posOrders.paidAmounts}) as paid
  where starts_with(paid ->> 'type', ${POINT_PAYMENT})
    and length(paid ->> 'type') > ${POINT_PAYMENT.length}
), 0))`;

const earnedAt = sql`coalesce(${loyaltyEntries.lotDatesFrom}, ${loyaltyEntries.createdAt})`;

type At = SQL | PgColumn;

const within = (at: At, span: Span) =>
  and(
    span.from ? sql`${at} >= ${span.from}` : undefined,
    span.to ? sql`${at} < ${span.to}` : undefined,
  ) ?? sql`true`;

const sumIn = (value: At, at: At, span: Span | null) =>
  (span
    ? sql<number>`coalesce(sum(${value}) filter (where ${within(at, span)}), 0)`
    : sql<number>`0`
  ).mapWith(Number);

const countIn = (at: At, span: Span | null) =>
  (span ? sql<number>`count(*) filter (where ${within(at, span)})` : sql<number>`0`).mapWith(
    Number,
  );

type Bought = 'spent' | 'purchases';

const totalOf = (measure: Bought, value: At, at: At, window: TierWindow) => {
  const of = (span: Span | null) =>
    measure === 'spent' ? sumIn(value, at, span) : countIn(at, span);

  return { current: of(window.current), previous: of(window.previous) };
};

const dealTotals = (tx: Tx, measure: Bought, window: TierWindow, ownerIds: string[]) =>
  tx
    .select({
      ownerId: deals.customerId,
      ...totalOf(measure, dealPaid, wonAt, window),
      currency: sql<string | null>`min(${deals.currency})`,
    })
    .from(deals)
    .innerJoin(stages, eq(stages.id, deals.stageId))
    .where(
      and(
        eq(stages.probability, 'won'),
        inArray(deals.customerId, ownerIds),
        within(wonAt, widest(window)),
      ),
    )
    .groupBy(deals.customerId);

const orderTotals = (
  tx: Tx,
  measure: Bought,
  wallet: Measured,
  window: TierWindow,
  ownerIds: string[],
) =>
  tx
    .select({
      ownerId: posOrders.buyerId,
      ...totalOf(measure, orderPaid, posOrders.paidAt, window),
      currency: sql<string | null>`min(${posOrders.currency})`,
    })
    .from(posOrders)
    .where(
      and(
        isNotNull(posOrders.paidAt),
        ne(posOrders.status, 'return'),
        eq(posOrders.buyerType, wallet.ownerType),
        inArray(posOrders.buyerId, ownerIds),
        within(posOrders.paidAt, widest(window)),
      ),
    )
    .groupBy(posOrders.buyerId);

const earnedTotals = (tx: Tx, wallet: Measured, window: TierWindow, ownerIds: string[]) =>
  tx
    .select({
      ownerId: loyaltyAccounts.ownerId,
      current: sumIn(loyaltyEntries.points, earnedAt, window.current),
      previous: sumIn(loyaltyEntries.points, earnedAt, window.previous),
      currency: sql<string | null>`null`,
    })
    .from(loyaltyEntries)
    .innerJoin(loyaltyAccounts, eq(loyaltyAccounts.id, loyaltyEntries.accountId))
    .where(
      and(
        eq(loyaltyAccounts.ownerType, wallet.ownerType),
        inArray(loyaltyAccounts.ownerId, ownerIds),
        eq(loyaltyEntries.walletId, wallet.id),
        eq(loyaltyEntries.action, 'add'),
        standing,
        within(earnedAt, widest(window)),
      ),
    )
    .groupBy(loyaltyAccounts.ownerId);

const rowsOf = async (tx: Tx, wallet: Measured, window: TierWindow, ownerIds: string[]) => {
  if (wallet.tierMeasure === 'earned') return earnedTotals(tx, wallet, window, ownerIds);

  const orders = await orderTotals(tx, wallet.tierMeasure, wallet, window, ownerIds);

  if (wallet.ownerType !== 'customer') return orders;

  return [...(await dealTotals(tx, wallet.tierMeasure, window, ownerIds)), ...orders];
};

/** What each of the owners reached in the window; one with nothing counted is left out. */
export const measureOwners = async (
  tx: Tx,
  wallet: Measured,
  window: TierWindow,
  ownerIds: string[],
) => {
  const reached = new Map<string, Reached>();

  if (!ownerIds.length) return reached;

  for (const row of await rowsOf(tx, wallet, window, ownerIds)) {
    if (!row.ownerId) continue;

    const before = reached.get(row.ownerId) ?? NOTHING;

    reached.set(row.ownerId, {
      current: before.current + row.current,
      previous: before.previous + row.previous,
      currency: before.currency ?? row.currency,
    });
  }

  return reached;
};

/**
 * The next `limit` owners after `after`, by id, a wallet's tiers reach: its owner type's open
 * accounts and, for purchase measures, everyone who bought. Each source is paged on its own
 * index, so a page never reads a whole table.
 */
export const ownersAfter = async (
  tx: Tx,
  wallet: Measured,
  after: string | null,
  limit: number,
) => {
  const accounts = tx
    .select({ ownerId: loyaltyAccounts.ownerId })
    .from(loyaltyAccounts)
    .where(
      and(
        eq(loyaltyAccounts.ownerType, wallet.ownerType),
        ne(loyaltyAccounts.status, 'closed'),
        after === null ? undefined : gt(loyaltyAccounts.ownerId, after),
      ),
    )
    .orderBy(loyaltyAccounts.ownerId)
    .limit(limit);

  if (wallet.tierMeasure === 'earned') return (await accounts).map((row) => row.ownerId);

  const buyers = tx
    .selectDistinct({ ownerId: sql<string>`${posOrders.buyerId}` })
    .from(posOrders)
    .where(
      and(
        eq(posOrders.buyerType, wallet.ownerType),
        isNotNull(posOrders.buyerId),
        isNotNull(posOrders.paidAt),
        ne(posOrders.status, 'return'),
        after === null ? undefined : gt(posOrders.buyerId, after),
      ),
    )
    .orderBy(posOrders.buyerId)
    .limit(limit);

  const customers = tx
    .selectDistinct({ ownerId: sql<string>`${deals.customerId}` })
    .from(deals)
    .innerJoin(stages, eq(stages.id, deals.stageId))
    .where(
      and(
        eq(stages.probability, 'won'),
        isNotNull(deals.customerId),
        after === null ? undefined : gt(deals.customerId, after),
      ),
    )
    .orderBy(deals.customerId)
    .limit(limit);

  const pages =
    wallet.ownerType === 'customer' ? union(accounts, buyers, customers) : union(accounts, buyers);

  return (await pages.orderBy(sql`1`).limit(limit)).map((row) => row.ownerId);
};
