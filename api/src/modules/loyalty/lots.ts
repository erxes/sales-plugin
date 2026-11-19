import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { loyaltyLots } from '#/db/schema/loyalty.ts';
import { roundPoints } from './periods.ts';

// Lots back a balance: each earning is one, spending takes the soonest-expiring, then oldest
// first. Callers hold the balance row's lock (`lockBalance`), so lot moves never race.

export interface BalanceRef {
  orgId: string;
  accountId: string;
  walletId: string;
}

export const addLot = async (
  tx: Tx,
  ref: BalanceRef,
  lot: {
    amount: number;
    pending: boolean;
    availableAt: Date;
    expiresAt: Date | null;
    entryId: string | null;
  },
) => {
  const amount = roundPoints(lot.amount);

  if (amount <= 0) return;

  await tx.insert(loyaltyLots).values({
    ...ref,
    entryId: lot.entryId,
    amount,
    remaining: amount,
    availableAt: lot.availableAt,
    expiresAt: lot.expiresAt,
    status: lot.pending ? 'pending' : 'available',
    createdAt: new Date(),
  });
};

/** The lots of one earning, or one lot, that a refund or an expiry takes from first. */
export interface Prefer {
  entryId?: string | null;
  lotId?: string | null;
}

const Taken = z.object({ taken: z.coerce.number() });

/**
 * Takes `amount` from the balance's open lots of `status`: the preferred ones first, then (unless
 * `onlyPreferred`) soonest-expiring, then oldest. One statement; returns how much it took.
 */
export const takeLots = async (
  tx: Tx,
  ref: BalanceRef,
  amount: number,
  status: 'pending' | 'available',
  prefer: Prefer = {},
  onlyPreferred = false,
) => {
  if (amount <= 0) return 0;

  const preferred = prefer.lotId
    ? sql`${loyaltyLots.id} = ${prefer.lotId}`
    : prefer.entryId
      ? sql`${loyaltyLots.entryId} = ${prefer.entryId}`
      : sql`false`;

  const result = await tx.execute(sql`
    with ordered as (
      select ${loyaltyLots.id} as id, ${loyaltyLots.remaining} as remaining,
        coalesce(sum(${loyaltyLots.remaining}) over (
          order by ${preferred} desc, ${loyaltyLots.expiresAt} asc nulls last,
            ${loyaltyLots.createdAt}, ${loyaltyLots.id}
          rows between unbounded preceding and 1 preceding
        ), 0) as before
      from ${loyaltyLots}
      where ${loyaltyLots.accountId} = ${ref.accountId}
        and ${loyaltyLots.walletId} = ${ref.walletId}
        and ${loyaltyLots.status} = ${status}
        and ${loyaltyLots.remaining} > 0
        and (${onlyPreferred ? preferred : sql`true`})
    ), moved as (
      update ${loyaltyLots} as lot
      set remaining = lot.remaining - least(o.remaining, ${amount}::numeric - o.before),
        status = case when lot.remaining - least(o.remaining, ${amount}::numeric - o.before) <= 0
          then 'closed' else lot.status end
      from ordered o
      where lot.id = o.id and o.before < ${amount}::numeric
      returning least(o.remaining, ${amount}::numeric - o.before) as took
    )
    select coalesce(sum(took), 0) as taken from moved`);

  return roundPoints(Taken.parse(result.rows[0]).taken);
};

/** A refunded or recalculated earning's lots follow the entry that replaced it. */
export const moveLots = (tx: Tx, fromEntryId: string, toEntryId: string) =>
  tx.update(loyaltyLots).set({ entryId: toEntryId }).where(eq(loyaltyLots.entryId, fromEntryId));
