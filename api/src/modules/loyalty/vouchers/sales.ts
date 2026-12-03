import { ORPCError } from '@orpc/server';
import { and, eq, inArray, isNull, not, or, type SQL, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { mapInSequence } from '#/modules/shared.ts';
import { voucherCampaigns, vouchers, voucherUses } from '#/db/schema/vouchers.ts';
import { assertHolder, assertSpend, type Spend } from '../coupons/check.ts';
import { type Actor, record, units } from './history.ts';
import { moveVoucher, refuse, voucherOf } from './lifecycle.ts';
import {
  type Campaign,
  expiresAtSql,
  type Holder,
  stateOf,
  type Use,
  type Voucher,
  type VoucherTarget,
} from './terms.ts';

// A voucher on an open sale, a deal or a POS order. A discount voucher is picked and held for one
// sale; a bonus voucher gives its free units on its owner's sales by itself, one use per sale.
// Each step locks the voucher first, so two sales never both take it or its last units.

/** The uses on the sale. */
export const onTarget = (target: VoucherTarget) =>
  sql`(${voucherUses.targetType} = ${target.targetType} and ${voucherUses.targetId} = ${target.targetId})`;

const targetOf = (use: Use): VoucherTarget => ({
  targetType: use.targetType,
  targetId: use.targetId,
});

/** The voucher's use on the sale, open or redeemed; undefined without one. */
const useOn = async (tx: Tx, voucherId: string, target: VoucherTarget) => {
  const [use] = await tx
    .select()
    .from(voucherUses)
    .where(and(eq(voucherUses.voucherId, voucherId), onTarget(target)));

  return use;
};

/** A use on a sale, with its voucher and campaign. */
export type OnSale = { use: Use; voucher: Voucher; campaign: Campaign };

const TAKEN = {
  held: 'This voucher is held by another sale',
  used: 'This voucher is already used',
  cancelled: 'This voucher is cancelled',
} as const;

/** Refuses a voucher the sale can't newly take: someone else's, not new, expired, or its campaign off. */
const assertOpen = (voucher: Voucher, campaign: Campaign, holders: Holder[]) => {
  assertHolder('voucher', voucher, holders);

  if (voucher.status === 'used' && voucher.voucherType === 'bonus') {
    throw refuse('This voucher’s free units are used up');
  }

  if (voucher.status !== 'new') throw refuse(TAKEN[voucher.status]);

  if (stateOf(voucher, campaign) === 'expired') throw refuse('This voucher has expired');

  if (campaign.status !== 'active') throw refuse(`${campaign.title} is not active`);
};

/**
 * Refuses a discount voucher the sale can't take: a bonus one, someone else's, cancelled, used,
 * held by another sale, expired, its campaign not active, or the sale's total outside the spend
 * it allows. One held for `target` is honoured as it was picked, even if it expired since, while
 * its owner is still on the sale; one `target` used passes whatever happened since. Returns it
 * with its campaign.
 */
export const checkVoucher = async (
  tx: Tx,
  input: {
    voucherId: string;
    holders: Holder[];
    target?: VoucherTarget;
    spend?: Spend;
    lock?: boolean;
  },
) => {
  const found = await voucherOf(tx, input.voucherId, input.lock);
  const { voucher, campaign } = found;

  if (voucher.voucherType === 'bonus') throw refuse('A bonus voucher applies by itself');

  const use = input.target ? await useOn(tx, voucher.id, input.target) : undefined;

  if (use?.redeemedAt) return found;

  if (use) assertHolder('voucher', voucher, input.holders);
  else assertOpen(voucher, campaign, input.holders);

  assertSpend('voucher', voucher.restrictions, input.spend);

  return found;
};

/**
 * Holds the discount voucher for the open sale once it passes `checkVoucher`. Holding it there
 * again changes nothing; another sale is refused.
 */
export const holdVoucher = async (
  tx: Tx,
  input: {
    voucherId: string;
    holders: Holder[];
    target: VoucherTarget;
    spend?: Spend;
    by: Actor;
  },
) => {
  const found = await checkVoucher(tx, { ...input, lock: true });

  // Passing while not new, it is this sale's already.
  if (found.voucher.status !== 'new') return found;

  const voucher = await moveVoucher(tx, found.voucher, ['new'], { status: 'held' });
  const { targetType, targetId } = input.target;

  await tx.insert(voucherUses).values({
    orgId: voucher.orgId,
    voucherId: voucher.id,
    targetType,
    targetId,
  });
  await record(tx, [
    { voucher, campaign: found.campaign, action: 'held', by: input.by, target: input.target },
  ]);

  return { voucher, campaign: found.campaign };
};

/** Deletes the open uses: a discount voucher is new again, a bonus one keeps its units for others. */
export const releaseUses = async (tx: Tx, rows: OnSale[], by: Actor) => {
  if (!rows.length) return;

  await tx.delete(voucherUses).where(
    inArray(
      voucherUses.id,
      rows.map(({ use }) => use.id),
    ),
  );

  const released = await mapInSequence(rows, async ({ use, voucher, campaign }) => ({
    use,
    campaign,
    voucher:
      voucher.voucherType === 'discount'
        ? await moveVoucher(tx, voucher, ['held'], { status: 'new' })
        : voucher,
  }));

  await record(
    tx,
    released.map(({ use, voucher, campaign }) => ({
      voucher,
      campaign,
      action: 'released',
      by,
      target: targetOf(use),
      quantity: use.quantity,
    })),
  );
};

/** Takes the voucher off the open sale; nothing if it isn't there, CONFLICT if the sale used it. */
export const releaseVoucher = async (
  tx: Tx,
  input: { voucherId: string; target: VoucherTarget; by: Actor },
) => {
  const { voucher, campaign } = await voucherOf(tx, input.voucherId, true);
  const use = await useOn(tx, voucher.id, input.target);

  if (!use) return;

  if (use.redeemedAt) {
    throw new ORPCError('CONFLICT', {
      message: 'The sale used this voucher: return the sale instead',
    });
  }

  await releaseUses(tx, [{ use, voucher, campaign }], input.by);
};

/**
 * The voucher's free units on the open sales `where` picks, for a select over `vouchers`. Built as
 * a query, so its link to the voucher keeps its table names even where drizzle drops them.
 */
const unitsHeld = (tx: Tx, where: SQL | undefined) => {
  const held = tx
    .select({ units: sql`sum(${voucherUses.quantity})` })
    .from(voucherUses)
    .where(and(eq(voucherUses.voucherId, vouchers.id), isNull(voucherUses.redeemedAt), where));

  return sql<number>`coalesce(${held}, 0)::int`;
};

/**
 * The holders' bonus vouchers giving free units of these products: open, unexpired and of an
 * active campaign, or with units on `target` already, honoured as they were taken. `left` is what
 * the sale can take: the count less what sales used and what other open sales hold. Oldest
 * expiry first.
 */
export const bonusVouchersFor = async (
  tx: Tx,
  holders: Holder[],
  productIds: string[],
  target?: VoucherTarget,
) => {
  if (!holders.length || !productIds.length) return [];

  const rows = await tx
    .select({
      voucher: vouchers,
      campaign: voucherCampaigns,
      elsewhere: unitsHeld(tx, target ? not(onTarget(target)) : undefined),
      here: target ? unitsHeld(tx, onTarget(target)) : sql<number>`0`,
    })
    .from(vouchers)
    .innerJoin(voucherCampaigns, eq(voucherCampaigns.id, vouchers.campaignId))
    .where(
      and(
        eq(vouchers.voucherType, 'bonus'),
        eq(vouchers.status, 'new'),
        inArray(vouchers.bonusProductId, productIds),
        or(
          ...holders.map((holder) =>
            and(eq(vouchers.ownerType, holder.ownerType), eq(vouchers.ownerId, holder.ownerId)),
          ),
        ),
      ),
    )
    .orderBy(sql`${expiresAtSql} asc nulls last`, vouchers.createdAt, vouchers.id);

  const now = new Date();

  return rows
    .filter(
      ({ voucher, campaign, here }) =>
        here > 0 || (campaign.status === 'active' && stateOf(voucher, campaign, now) !== 'expired'),
    )
    .map(({ voucher, campaign, elsewhere }) => ({
      voucher,
      campaign,
      left: (voucher.bonusCount ?? 0) - voucher.bonusUsed - elsewhere,
    }))
    .filter(({ left }) => left > 0);
};

/** Refuses more free units than the sale can take: from a voucher it can take, as many as are left. */
const assertUnitsLeft = async (
  tx: Tx,
  { voucher, campaign }: { voucher: Voucher; campaign: Campaign },
  input: { holders: Holder[]; target: VoucherTarget; quantity: number },
) => {
  assertOpen(voucher, campaign, input.holders);

  const [held] = await tx
    .select({ elsewhere: unitsHeld(tx, not(onTarget(input.target))) })
    .from(vouchers)
    .where(eq(vouchers.id, voucher.id));

  const left = (voucher.bonusCount ?? 0) - voucher.bonusUsed - (held?.elsewhere ?? 0);

  if (input.quantity > left) throw refuse(`This voucher has ${units(Math.max(left, 0))} left`);
};

/**
 * Sets the bonus voucher's free units on the open sale to `quantity`; 0 takes them off. Fewer
 * always pass; more need a voucher the sale can take, with that many left. Once the sale used
 * them they change only by returning it.
 */
export const holdBonus = async (
  tx: Tx,
  input: {
    voucherId: string;
    holders: Holder[];
    target: VoucherTarget;
    quantity: number;
    by: Actor;
  },
) => {
  if (!Number.isInteger(input.quantity) || input.quantity < 0) {
    throw refuse('Free units are a whole number');
  }

  const found = await voucherOf(tx, input.voucherId, true);
  const { voucher, campaign } = found;

  if (voucher.voucherType !== 'bonus') throw refuse('Only a bonus voucher gives free units');

  const use = await useOn(tx, voucher.id, input.target);

  if (use?.redeemedAt) {
    if (use.quantity === input.quantity) return found;

    throw new ORPCError('CONFLICT', {
      message: `The sale used ${units(use.quantity)} of this voucher: return the sale to change them`,
    });
  }

  if (input.quantity === (use?.quantity ?? 0)) return found;

  if (!input.quantity) {
    if (use) await releaseUses(tx, [{ use, voucher, campaign }], input.by);

    return found;
  }

  if (input.quantity > (use?.quantity ?? 0)) await assertUnitsLeft(tx, found, input);

  const { targetType, targetId } = input.target;

  await tx
    .insert(voucherUses)
    .values({
      orgId: voucher.orgId,
      voucherId: voucher.id,
      targetType,
      targetId,
      quantity: input.quantity,
    })
    .onConflictDoUpdate({
      target: [
        voucherUses.orgId,
        voucherUses.voucherId,
        voucherUses.targetType,
        voucherUses.targetId,
      ],
      set: { quantity: input.quantity },
    });
  await record(tx, [
    {
      voucher,
      campaign,
      action: 'held',
      by: input.by,
      target: input.target,
      quantity: input.quantity,
    },
  ]);

  return found;
};
