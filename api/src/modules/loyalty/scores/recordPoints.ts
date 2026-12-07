import { passCoreError } from '@erxes/plugin-sdk';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { core, permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { loyaltySettlements, SETTLED_TARGETS } from '#/db/schema/loyalty.ts';
import { readsCore } from '#/orpc.ts';
import { Id } from '#/modules/shared.ts';
import { Owner } from '../schemas.ts';
import { liveWallet, salesWallets, shareCap, type Wallet } from '../wallets.ts';
import { SpendLimit } from './schemas.ts';

// What selling screens read of loyalty for one sale: what a wallet may pay of it, by core's
// quote, with what the sale already pays from the wallet back in it.

/** Selling screens read what a customer may earn or spend. */
export const selling = [
  permission('loyalty.view'),
  permission('deal.manage'),
  permission('pos_order.change_payments'),
] as const;

export const Target = z.object({ targetType: z.enum(SETTLED_TARGETS), targetId: Id });

/** What the sale already pays from the wallet for the owner, as core last confirmed it. */
export const paidOn = async (
  tx: Tx,
  target: z.infer<typeof Target>,
  owner: Owner,
  walletId: string,
) => {
  const [paid] = await tx
    .select({ points: loyaltySettlements.points, amount: loyaltySettlements.amount })
    .from(loyaltySettlements)
    .where(
      and(
        eq(loyaltySettlements.targetType, target.targetType),
        eq(loyaltySettlements.targetId, target.targetId),
        eq(loyaltySettlements.walletId, walletId),
        eq(loyaltySettlements.ownerType, owner.ownerType),
        eq(loyaltySettlements.ownerId, owner.ownerId),
        eq(loyaltySettlements.direction, 'spend'),
      ),
    );

  return paid ?? { points: 0, amount: 0 };
};

/**
 * The most a sale of `totalAmount` may pay from the wallet: core's quote on what the owner holds,
 * which applies the wallet's rules as its spend and settle do. A sale being edited keeps what it
 * pays from the wallet already, which core's quote can't see, within the share of the sale
 * (`shareCap`). `blocked` says why it may pay nothing more.
 */
export const spendLimit = async (
  orgId: string,
  wallet: Wallet,
  owner: Owner,
  totalAmount: number,
  paid: { points: number; amount: number },
): Promise<z.infer<typeof SpendLimit>> => {
  const loyalty = core.forOrg(orgId).loyalty;

  const common = {
    walletName: wallet.name,
    pointValue: wallet.pointValue,
    step: wallet.spendRules.step,
  };

  if (totalAmount <= 0) {
    const { data } = await loyalty
      .balance({ ...owner, walletId: wallet.id })
      .catch(passCoreError('loyalty'));

    const balance = Math.max(0, data[0]?.available ?? 0) + paid.points;

    return { ...common, balance, maxAmount: 0, blocked: 'empty' };
  }

  const quote = await loyalty
    .quote({ ...owner, walletId: wallet.id, amount: totalAmount })
    .catch(passCoreError('loyalty'));

  const balance = quote.available + paid.points;

  // A frozen or closed account, or an archived wallet, takes no payment, kept or new.
  if (quote.blocked === 'frozen' || quote.blocked === 'closed' || quote.blocked === 'archived') {
    return { ...common, balance, maxAmount: 0, blocked: quote.blocked };
  }

  if (!paid.amount)
    return { ...common, balance, maxAmount: quote.maxAmount, blocked: quote.blocked };

  const maxAmount = Math.min(quote.maxAmount + paid.amount, shareCap(totalAmount, wallet));

  return {
    ...common,
    balance,
    maxAmount,
    blocked: maxAmount > 0 ? null : (quote.blocked ?? 'maxShare'),
  };
};

/** The most a deal or POS order may pay with the wallet's points, by its spending rules. */
const limit = readsCore(...selling)
  .route({
    summary: "Get the most a sale may pay with an owner's points, in the smallest currency unit",
  })
  .input(
    Owner.extend({
      walletId: Id,
      totalAmount: z.number().int().min(0).max(1e13),
      target: Target.nullish(),
    }),
  )
  .output(SpendLimit)
  .handler(async ({ input, context: { member, inOrg } }) => {
    const owner = { ownerType: input.ownerType, ownerId: input.ownerId };
    const wallet = liveWallet(await salesWallets(member.orgId), input.walletId, owner.ownerType);
    const target = input.target;

    const paid = target
      ? await inOrg((tx) => paidOn(tx, target, owner, wallet.id))
      : { points: 0, amount: 0 };

    return spendLimit(member.orgId, wallet, owner, input.totalAmount, paid);
  });

export const recordPointProcedures = { spendLimit: limit };
