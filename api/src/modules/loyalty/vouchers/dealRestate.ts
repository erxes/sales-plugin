import { ORPCError } from '@orpc/server';
import { and, eq } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import type { CouponRestrictions } from '#/db/schema/coupons.ts';
import { deals } from '#/db/schema/deals.ts';
import { stages } from '#/db/schema/pipelines.ts';
import { voucherUses } from '#/db/schema/vouchers.ts';
import { logger } from '#/logger.ts';
import { dealHolders } from '#/modules/deals/deals.service.ts';
import { linesOf, lockDeal } from '#/modules/deals/lines.service.ts';
import { notFound } from '#/modules/shared.ts';
import { coveredProducts, type Spend } from '../coupons/check.ts';
import { holdBonusUnits, usedOffers } from './dealBonus.ts';
import {
  addParts,
  discountParts,
  freeParts,
  type Line,
  NOTHING_OFF,
  productsOn,
  spreadUnits,
  takenBy,
  totalBeforeOffers,
  writeVoucherLines,
} from './dealLines.ts';
import type { Actor } from './history.ts';
import { refuse } from './lifecycle.ts';
import { checkVoucher, holdVoucher, type OnSale, onTarget, releaseVoucher } from './sales.ts';
import { releaseTarget, vouchersOn } from './settle.ts';
import type { VoucherTarget } from './terms.ts';

// Which vouchers a deal holds, kept in step with it. A discount voucher is picked by a member and
// held while the deal is open; its holders' bonus vouchers give their free units by themselves.
// Each restate lets go of what the deal can no longer take, and writes what the rest take off.

export const dealTarget = (dealId: string): VoucherTarget => ({
  targetType: 'deal',
  targetId: dealId,
});

/** Where a deal stands for its vouchers: open, won (they are used) or closed (lost or archived). */
type Standing = 'open' | 'won' | 'closed';

/** Where the deal stands, from its stage's probability and whether it is archived. */
export const standingOf = (deal: { probability: string; archivedAt: Date | null }): Standing => {
  if (deal.probability === 'won') return 'won';

  return deal.archivedAt || deal.probability === 'lost' ? 'closed' : 'open';
};

/** The deal as its vouchers see it: who it is for, its currency and where it stands. */
export const dealStanding = async (tx: Tx, dealId: string) => {
  const [deal] = await tx
    .select({
      customerId: deals.customerId,
      companyId: deals.companyId,
      currency: deals.currency,
      archivedAt: deals.archivedAt,
      probability: stages.probability,
    })
    .from(deals)
    .innerJoin(stages, eq(stages.id, deals.stageId))
    .where(eq(deals.id, dealId));

  if (!deal) throw notFound('deal');

  return { ...deal, standing: standingOf(deal) };
};

/** The deal's discount voucher, held or used, among its vouchers; one at most. */
export const pickedOf = <T extends { voucher: { voucherType: string } }>(uses: T[]) =>
  uses.find(({ voucher }) => voucher.voucherType === 'discount');

/** The deal used its discount voucher when it was won: it stays until the deal leaves won. */
const usedWhenWon = (title: string) =>
  `The deal used voucher ${title} when it was won, so it stays`;

/**
 * Why the deal can't take another discount voucher: it used its own when won, or it is won, lost
 * or archived. Null while it can.
 */
export const pickRefusal = (
  deal: { standing: Standing; archivedAt: Date | null },
  picked: { title: string; redeemed: boolean } | null,
) => {
  if (picked?.redeemed) return usedWhenWon(picked.title);

  if (deal.standing === 'won') return 'The deal is won: move it back to an open stage first';

  if (deal.standing === 'open') return null;

  return deal.archivedAt
    ? 'The deal is archived: restore it first'
    : 'The deal is lost: move it back to an open stage first';
};

/** What a restate read before asking core: the discount voucher, and the products it covers. */
interface Plan {
  /** The discount voucher the deal takes; null: none. */
  voucherId: string | null;
  /** The products on the lines, ticked or not, when `covered` was read. */
  productIds: string[];
  covered: Set<string>;
}

/** The products the discount voucher's restrictions cover, asked of core outside a transaction. */
export const coveredBy = (
  orgId: string,
  restrictions: CouponRestrictions | null,
  productIds: string[],
) =>
  restrictions
    ? coveredProducts(orgId, restrictions, productIds)
    : Promise.resolve(new Set<string>());

interface OpenDeal {
  target: VoucherTarget;
  holders: ReturnType<typeof dealHolders>;
  spend: Spend;
  picked: OnSale | undefined;
  by: Actor;
}

/**
 * Refuses changing the deal's discount voucher once the deal used it, and picking one while the
 * deal is won, lost or archived. Taking off one it only holds, or keeping the same, always passes.
 */
const assertPick = (
  deal: { standing: Standing; archivedAt: Date | null },
  picked: OnSale | undefined,
  voucherId: string | null,
) => {
  if ((picked?.voucher.id ?? null) === voucherId) return;

  if (picked?.use.redeemedAt) {
    throw new ORPCError('CONFLICT', { message: usedWhenWon(picked.campaign.title) });
  }

  const why = voucherId === null ? null : pickRefusal(deal, null);

  if (why) throw refuse(why);
};

/** Holds the picked voucher, letting go of another one first: a deal takes one at a time. */
const pickDiscount = async (tx: Tx, deal: OpenDeal, voucherId: string | null) => {
  const { picked, holders, target, spend, by } = deal;

  if (picked?.use.redeemedAt) return picked.voucher;

  if (picked && picked.voucher.id !== voucherId) {
    await releaseVoucher(tx, { voucherId: picked.voucher.id, target, by });
  }

  if (!voucherId) return null;

  return (await holdVoucher(tx, { voucherId, holders, target, spend, by })).voucher;
};

/** Keeps the picked voucher while the deal can still take it; else it lets it go. */
const keepDiscount = async (tx: Tx, deal: OpenDeal) => {
  const { picked, holders, target, spend, by } = deal;

  if (!picked || picked.use.redeemedAt) return picked?.voucher ?? null;

  const kept = await checkVoucher(tx, {
    voucherId: picked.voucher.id,
    holders,
    target,
    spend,
  }).then(
    () => true,
    (error: unknown) => {
      if (error instanceof ORPCError) return false;

      throw error;
    },
  );

  if (kept) return picked.voucher;

  await releaseVoucher(tx, { voucherId: picked.voucher.id, target, by });

  return null;
};

const sameProducts = (lines: Line[], productIds: string[]) => {
  const now = productsOn(lines);

  return now.length === productIds.length && now.every((id) => productIds.includes(id));
};

/**
 * Keeps on the discount voucher's use the deal's products its restrictions cover, as core
 * answered, so a win prices the lines it ticks without asking core.
 */
const keepCovered = async (
  tx: Tx,
  { target, voucherId, picked }: { target: VoucherTarget; voucherId: string; picked?: OnSale },
  covered: Set<string>,
) => {
  const ids = [...covered].toSorted();
  const stored = picked?.voucher.id === voucherId ? picked.use.coveredProductIds : null;

  if (stored?.length === ids.length && stored.every((id, index) => id === ids[index])) return;

  await tx
    .update(voucherUses)
    .set({ coveredProductIds: ids })
    .where(and(eq(voucherUses.voucherId, voucherId), onTarget(target)));
};

/** A won deal keeps what it used, priced on its lines as they are; a lost or archived one, none. */
const settleEnded = async (
  tx: Tx,
  ended: {
    dealId: string;
    deal: Awaited<ReturnType<typeof dealStanding>>;
    lines: Line[];
    uses: OnSale[];
    by: Actor;
  },
  covered: Set<string>,
) => {
  const { dealId, deal, lines, by } = ended;
  const target = dealTarget(dealId);

  if (deal.standing === 'closed') await releaseTarget(tx, target, by);

  const used = deal.standing === 'won' ? ended.uses : [];
  const discount = pickedOf(used);
  const { free } = spreadUnits(lines, usedOffers(used));

  if (discount)
    await keepCovered(tx, { target, voucherId: discount.voucher.id, picked: discount }, covered);

  await writeVoucherLines(
    tx,
    dealId,
    lines,
    addParts(
      discountParts(lines, deal.currency, discount?.voucher ?? null, covered, free),
      freeParts(lines, free),
    ),
  );
};

/**
 * In the deal's transaction: settles which vouchers the deal holds and writes what they take off
 * its lines. `pick` holds `plan.voucherId`, refusing one the deal can't take; `restate` keeps the
 * picked one while the deal can still take it. A won deal keeps what it used; a lost or archived
 * one holds nothing. False, with nothing written, when the deal changed since `plan` was read.
 */
export const settleOnDeal = async (
  tx: Tx,
  dealId: string,
  plan: Plan,
  { mode, by }: { mode: 'pick' | 'restate'; by: Actor },
) => {
  await lockDeal(tx, dealId);

  const deal = await dealStanding(tx, dealId);
  const target = dealTarget(dealId);
  const lines = await linesOf(tx, dealId);
  const uses = await vouchersOn(tx, target);
  const picked = pickedOf(uses);

  if (
    (mode === 'restate' && (picked?.voucher.id ?? null) !== plan.voucherId) ||
    (plan.voucherId !== null && !sameProducts(lines, plan.productIds))
  ) {
    return false;
  }

  if (mode === 'pick') assertPick(deal, picked, plan.voucherId);

  if (deal.standing !== 'open') {
    await settleEnded(tx, { dealId, deal, lines, uses, by }, plan.covered);

    return true;
  }

  const holders = dealHolders(deal);
  const spend = { totalAmount: totalBeforeOffers(lines, deal.currency), currency: deal.currency };
  const open = { target, holders, spend, picked, by };

  const discount =
    mode === 'pick' ? await pickDiscount(tx, open, plan.voucherId) : await keepDiscount(tx, open);

  // The free units come off first; the discount takes its share of what the lines have left.
  const free = await holdBonusUnits(tx, { lines, holders, target, uses, by });
  const off = discountParts(lines, deal.currency, discount, plan.covered, free);

  // A new pick takes something; one held that came to take nothing stays, and the deal shows it.
  if (discount && discount.id !== picked?.voucher.id && !takenBy(off)) throw refuse(NOTHING_OFF);

  if (discount) await keepCovered(tx, { target, voucherId: discount.id, picked }, plan.covered);

  await writeVoucherLines(tx, dealId, lines, addParts(off, freeParts(lines, free)));

  return true;
};

/** Tries a deal changed meanwhile this many times. */
export const ATTEMPTS = 3;

/**
 * Restates the deal's vouchers after its lines, customer, company or standing changed: what the
 * deal can no longer take is let go, its holders' free units follow its lines, and each line gets
 * off what they give. Reads core outside the transactions; a deal changed meanwhile is read again.
 */
export const restateDealVouchers = async (
  orgId: string,
  dealId: string,
  by: Actor,
  attempt = 1,
): Promise<void> => {
  const read = await withOrg(orgId, async (tx) => {
    const [deal] = await tx.select({ id: deals.id }).from(deals).where(eq(deals.id, dealId));

    if (!deal) return null;

    const picked = pickedOf(await vouchersOn(tx, dealTarget(dealId)));

    return {
      voucherId: picked?.voucher.id ?? null,
      restrictions: picked?.voucher.restrictions ?? null,
      productIds: productsOn(await linesOf(tx, dealId)),
    };
  });

  if (!read) return;

  const plan = { ...read, covered: await coveredBy(orgId, read.restrictions, read.productIds) };

  const settled = await withOrg(orgId, (tx) =>
    settleOnDeal(tx, dealId, plan, { mode: 'restate', by }),
  );

  if (!settled && attempt < ATTEMPTS) await restateDealVouchers(orgId, dealId, by, attempt + 1);
};

/** For a change's follow-up: a failure is logged, and the next change restates again. */
export const restateDealVouchersQuietly = (orgId: string, dealId: string, by: Actor) =>
  restateDealVouchers(orgId, dealId, by).catch((error: unknown) => {
    logger.warn({ err: error, orgId, dealId }, 'deal vouchers not restated');
  });
