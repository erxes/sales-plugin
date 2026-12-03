import { and, eq, inArray, isNotNull, isNull, type SQL, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { mapInSequence } from '#/modules/shared.ts';
import { voucherCampaigns, vouchers, voucherUses } from '#/db/schema/vouchers.ts';
import { type Actor, record } from './history.ts';
import { moveVoucher } from './lifecycle.ts';
import { onTarget, type OnSale, releaseUses } from './sales.ts';
import type { VoucherTarget } from './terms.ts';

// What the end of a sale does to its vouchers. Won or paid, it redeems what it holds; cancelled or
// removed while open, it releases them; moved back out of won, or returned once paid, it gives
// back what it used. Each locks the sale's vouchers first, and a second call finds nothing left
// to move, so each is safe to repeat.

const usesWhere = (tx: Tx, where: SQL | undefined): Promise<OnSale[]> =>
  tx
    .select({ use: voucherUses, voucher: vouchers, campaign: voucherCampaigns })
    .from(voucherUses)
    .innerJoin(vouchers, eq(vouchers.id, voucherUses.voucherId))
    .innerJoin(voucherCampaigns, eq(voucherCampaigns.id, vouchers.campaignId))
    .where(where)
    .orderBy(voucherUses.createdAt, voucherUses.id);

/** The sale's vouchers: each use, held or redeemed, with its voucher and campaign, oldest first. */
export const vouchersOn = (tx: Tx, target: VoucherTarget) => usesWhere(tx, onTarget(target));

/**
 * The sale's held or redeemed uses, their vouchers locked. Vouchers lock first, in id order, so
 * sales sharing a bonus voucher wait for each other rather than deadlock; the uses are read after,
 * so whatever a sale that held a lock changed has committed.
 */
const lockedOn = async (tx: Tx, target: VoucherTarget, redeemed: boolean) => {
  const which = and(
    onTarget(target),
    redeemed ? isNotNull(voucherUses.redeemedAt) : isNull(voucherUses.redeemedAt),
  );

  await tx
    .select({ id: vouchers.id })
    .from(vouchers)
    .where(
      inArray(vouchers.id, tx.select({ id: voucherUses.voucherId }).from(voucherUses).where(which)),
    )
    .orderBy(vouchers.id)
    .for('update');

  return usesWhere(tx, which);
};

/** The voucher once a sale took its use: a discount one is used; a bonus one, once out of units. */
const take = (tx: Tx, { use, voucher }: OnSale, now: Date) => {
  if (voucher.voucherType === 'discount') {
    return moveVoucher(tx, voucher, ['held'], { status: 'used', usedAt: now });
  }

  const after = sql`${vouchers.bonusUsed} + ${use.quantity}`;

  return moveVoucher(tx, voucher, ['new'], {
    bonusUsed: after,
    status: sql`case when ${after} >= ${vouchers.bonusCount} then 'used' else ${vouchers.status} end`,
    usedAt: sql`case when ${after} >= ${vouchers.bonusCount} then ${now} else ${vouchers.usedAt} end`,
  });
};

/** A sale won or paid redeems what it holds; the count of uses it redeemed. */
export const redeemTarget = async (tx: Tx, target: VoucherTarget, by: Actor) => {
  const rows = await lockedOn(tx, target, false);

  if (!rows.length) return 0;

  const now = new Date();

  await tx
    .update(voucherUses)
    .set({ redeemedAt: now })
    .where(
      inArray(
        voucherUses.id,
        rows.map(({ use }) => use.id),
      ),
    );

  const used = await mapInSequence(rows, async (row) => ({
    ...row,
    voucher: await take(tx, row, now),
  }));

  await record(
    tx,
    used.map(({ use, voucher, campaign }) => ({
      voucher,
      campaign,
      action: 'used',
      by,
      target,
      quantity: use.quantity,
    })),
  );

  return rows.length;
};

/** A sale cancelled or removed while open releases what it holds; the count of uses released. */
export const releaseTarget = async (tx: Tx, target: VoucherTarget, by: Actor) => {
  const rows = await lockedOn(tx, target, false);

  await releaseUses(tx, rows, by);

  return rows.length;
};

/**
 * The voucher once its use came back: a discount one is new; a bonus one has its units back, and
 * is new again if it had run out. A cancelled one stays cancelled.
 */
const giveBack = (tx: Tx, { use, voucher }: OnSale) => {
  if (voucher.voucherType === 'discount') {
    return moveVoucher(tx, voucher, ['used'], { status: 'new', usedAt: null });
  }

  const ranOut = sql`${vouchers.status} = 'used'`;

  return moveVoucher(tx, voucher, ['new', 'used', 'cancelled'], {
    bonusUsed: sql`${vouchers.bonusUsed} - ${use.quantity}`,
    status: sql`case when ${ranOut} then 'new' else ${vouchers.status} end`,
    usedAt: sql`case when ${ranOut} then null else ${vouchers.usedAt} end`,
  });
};

/**
 * A won deal moved back out of won, or a paid order returned, gives back what it used, each
 * voucher keeping its own end; the count of uses given back.
 */
export const returnTarget = async (tx: Tx, target: VoucherTarget, by: Actor) => {
  const rows = await lockedOn(tx, target, true);

  if (!rows.length) return 0;

  await tx.delete(voucherUses).where(
    inArray(
      voucherUses.id,
      rows.map(({ use }) => use.id),
    ),
  );

  const returned = await mapInSequence(rows, async (row) => ({
    ...row,
    voucher: await giveBack(tx, row),
  }));

  await record(
    tx,
    returned.map(({ use, voucher, campaign }) => ({
      voucher,
      campaign,
      action: 'returned',
      by,
      target,
      quantity: use.quantity,
    })),
  );

  return rows.length;
};
