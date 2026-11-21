import { ORPCError } from '@orpc/server';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { pos, posOrders } from '#/db/schema/pos.ts';
import type { PosRef } from '#/modules/pos/client/config.ts';
import { found } from '#/modules/shared.ts';
import { ownerAccount } from '../accounts.service.ts';
import { withBalances } from '../balances.ts';
import { Owner } from '../schemas.ts';
import { paymentWallet } from './pointPayments.ts';
import { spendLimit } from './spend.ts';

// What a POS till asks of loyalty while taking an order: the buyer's points, and how much of
// the order a wallet's payment type may pay.

/** The buyer's account with its balances, pending points, tiers and what expires soon. */
export const posOwnerSummary = ({ orgId }: PosRef, owner: Owner) =>
  withOrg(orgId, async (tx) => {
    const account = await ownerAccount(tx, owner);

    return { account: account ? await withBalances(tx, account) : null };
  });

export const PosSpendLimit = Owner.extend({
  /** A point payment type of this POS. */
  paymentType: z.string().trim().min(1).max(50),
  totalAmount: z.number().min(0).max(1e13),
  /** The order's id on the till, when it was pushed before: what it paid stays available. */
  orderClientId: z.string().trim().min(1).max(100).optional(),
});

/** The most the order may pay with the payment type's wallet, and the balance behind it. */
export const posSpendLimit = ({ orgId, posId }: PosRef, input: z.infer<typeof PosSpendLimit>) =>
  withOrg(orgId, async (tx) => {
    const { paymentTypes } = found('POS')(
      await tx.select({ paymentTypes: pos.paymentTypes }).from(pos).where(eq(pos.id, posId)),
    );

    const walletId = paymentWallet(input.paymentType);

    if (!walletId || !paymentTypes.some((row) => row.walletId === walletId)) {
      throw new ORPCError('BAD_REQUEST', {
        message: `${input.paymentType} is not a points payment of this POS`,
      });
    }

    const [order] = input.orderClientId
      ? await tx
          .select({ id: posOrders.id })
          .from(posOrders)
          .where(and(eq(posOrders.posId, posId), eq(posOrders.clientId, input.orderClientId)))
      : [];

    return spendLimit(tx, {
      walletId,
      owner: { ownerType: input.ownerType, ownerId: input.ownerId },
      totalAmount: input.totalAmount,
      target: order ? { targetType: 'pos_order', targetId: order.id } : null,
    });
  });
