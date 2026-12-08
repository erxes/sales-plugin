import { z } from 'zod';
import { permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { SALE_TARGETS } from '#/db/schema/loyalty.ts';
import type { PaymentType } from '#/db/schema/pipelines.ts';
import { readsCore } from '#/orpc.ts';
import { Id } from '#/modules/shared.ts';
import { liveProgram, type Program, salesPrograms } from '../programs.ts';
import { PointOwner } from '../schemas.ts';
import { balanceOf } from './paying.ts';
import { dealOf, orderOf } from './purchases.ts';
import { SpendLimit } from './schemas.ts';
import { rowsOf, type Target as SaleTarget } from './standing.ts';

// What selling screens read of loyalty for one sale: what a programme may pay of it.

/** Selling screens read what a customer may earn or spend. */
export const selling = [
  permission('loyalty.view'),
  permission('deal.manage'),
  permission('pos_order.change_payments'),
] as const;

export const Target = z.object({ targetType: z.enum(SALE_TARGETS), targetId: Id });

/** What the sale pays from the programme for the owner now: the points, and the money they pay. */
export const paidOn = async (tx: Tx, target: SaleTarget, owner: PointOwner, programId: string) => {
  const row = (await rowsOf(tx, target)).find(
    (candidate) =>
      candidate.kind === 'spend' &&
      candidate.ref === programId &&
      candidate.ownerType === owner.ownerType &&
      candidate.ownerId === owner.ownerId,
  );

  return { points: row?.points ?? 0, amount: row?.amount ?? 0 };
};

/** The payment type of the sale's pipeline or POS that pays from the programme. */
const typeOn = async (tx: Tx, target: SaleTarget, programId: string) => {
  const record =
    target.targetType === 'deal'
      ? await dealOf(tx, target.targetId)
      : await orderOf(tx, target.targetId);

  return record?.paymentTypes.find((type) => type.programId === programId);
};

/**
 * The most a sale of `totalAmount` may pay from the programme by its payment type's rules, and
 * the balance behind it: the owner's in core, with what the sale already pays from it (`paid`).
 * `blocked` says why it may pay nothing.
 */
export const spendLimit = async (
  orgId: string,
  program: Program,
  owner: PointOwner,
  sale: {
    totalAmount: number;
    type: PaymentType | undefined;
    paid: { points: number; amount: number };
  },
): Promise<z.infer<typeof SpendLimit>> => {
  const held = await balanceOf(orgId, owner, program.id);
  const balance = held + sale.paid.points;
  const common = { programName: program.name, pointValue: program.pointValue, balance };
  const { minBalance, maxShare } = sale.type ?? {};

  if (minBalance && balance < minBalance) return { ...common, maxAmount: 0, blocked: 'belowMin' };

  const share = maxShare ? Math.floor((sale.totalAmount * maxShare) / 100) : sale.totalAmount;
  const more = Math.max(0, held) * program.pointValue;
  const maxAmount = Math.max(0, Math.min(share, sale.paid.amount + more));

  return { ...common, maxAmount, blocked: maxAmount > 0 ? null : 'empty' };
};

/** The most a deal or POS order may pay with the programme's points, by its payment type's rules. */
const limit = readsCore(...selling)
  .route({
    summary: "Get the most a sale may pay with an owner's points, in the smallest currency unit",
  })
  .input(
    PointOwner.extend({
      programId: Id,
      totalAmount: z.number().int().min(0).max(1e13),
      target: Target.nullish(),
    }),
  )
  .output(SpendLimit)
  .handler(async ({ input, context: { member, inOrg } }) => {
    const owner = { ownerType: input.ownerType, ownerId: input.ownerId };
    const program = liveProgram(await salesPrograms(member.orgId), input.programId);
    const target = input.target;

    const sale = target
      ? await inOrg(async (tx) => ({
          paid: await paidOn(tx, target, owner, program.id),
          type: await typeOn(tx, target, program.id),
        }))
      : { paid: { points: 0, amount: 0 }, type: undefined };

    return spendLimit(member.orgId, program, owner, { ...sale, totalAmount: input.totalAmount });
  });

export const recordPointProcedures = { spendLimit: limit };
