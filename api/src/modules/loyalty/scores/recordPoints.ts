import { z } from 'zod';
import { permission } from '#/core.ts';
import { reads } from '#/orpc.ts';
import { Id } from '#/modules/shared.ts';
import { Owner } from '../schemas.ts';
import { spendLimit } from './spend.ts';

// What selling screens read of loyalty for one sale: what a wallet may pay of it.

/** Selling screens read what a customer may earn or spend. */
export const selling = [
  permission('loyalty.view'),
  permission('deal.manage'),
  permission('pos_order.change_payments'),
] as const;

export const Target = z.object({ targetType: z.enum(['deal', 'pos_order']), targetId: Id });

const SpendLimit = z.object({
  walletName: z.string(),
  balance: z.number(),
  pointValue: z.number(),
  maxAmount: z.number(),
  step: z.number().nullable(),
  blocked: z.enum(['frozen', 'belowMin', 'empty']).nullable(),
});

/** The most a deal or POS order may pay with the wallet's points, by its spending rules. */
const limit = reads(...selling)
  .route({
    summary: "Get the most a sale may pay with an owner's points, in the smallest currency unit",
  })
  .input(
    Owner.extend({
      walletId: Id,
      totalAmount: z.number().min(0).max(1e13),
      target: Target.nullish(),
    }),
  )
  .output(SpendLimit)
  .handler(({ input, context: { tx } }) =>
    spendLimit(tx, {
      walletId: input.walletId,
      owner: { ownerType: input.ownerType, ownerId: input.ownerId },
      totalAmount: input.totalAmount,
      target: input.target ?? null,
    }),
  );

export const recordPointProcedures = { spendLimit: limit };
