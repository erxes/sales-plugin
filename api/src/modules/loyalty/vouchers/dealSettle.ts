import type { Tx } from '#/db/client.ts';
import type { deals } from '#/db/schema/deals.ts';
import type { FollowUp } from '#/orpc.ts';
import { dealHolders } from '#/modules/deals/deals.service.ts';
import { linesOf } from '#/modules/deals/lines.service.ts';
import { holdBonusUnits } from './dealBonus.ts';
import {
  addParts,
  discountParts,
  freeParts,
  HELD_FOR_NOTHING,
  takenBy,
  totalBeforeOffers,
  writeVoucherLines,
} from './dealLines.ts';
import { dealTarget, pickedOf, restateDealVouchersQuietly, standingOf } from './dealRestate.ts';
import type { Actor } from './history.ts';
import { refuse } from './lifecycle.ts';
import { checkVoucher } from './sales.ts';
import { redeemTarget, releaseTarget, returnTarget, vouchersOn } from './settle.ts';

// What the end of a deal does to its vouchers, in the transaction that ends it. Won, it uses what
// it holds; lost or archived while open, it lets go of them; moved back out of won, it gives back
// what it used; removed, it does both. Points go back the same way when a deal is removed.

type Deal = typeof deals.$inferSelect;

type Stage = { probability: string };

/** Takes every voucher's discount off the deal's lines, once it holds none. */
const clearLines = async (tx: Tx, dealId: string) =>
  writeVoucherLines(tx, dealId, await linesOf(tx, dealId), new Map());

/**
 * A deal entering a won stage uses its vouchers, priced again on its lines as they stand, ticked
 * by the stage or not, without asking core: the discount voucher covers the products stored when
 * it was last priced, and the free units follow the lines, a bonus voucher whose owner left the
 * deal letting go of them. The discount voucher is checked as it was picked: one whose owner left,
 * whose spend the deal doesn't meet, or that takes nothing refuses the move. Winning again uses
 * nothing more.
 */
const redeemDealVouchers = async (tx: Tx, deal: Deal, by: Actor) => {
  const target = dealTarget(deal.id);
  const uses = await vouchersOn(tx, target);
  const lines = await linesOf(tx, deal.id);
  const holders = dealHolders(deal);
  const picked = pickedOf(uses.filter(({ use }) => use.redeemedAt === null));

  if (picked) {
    await checkVoucher(tx, {
      voucherId: picked.voucher.id,
      holders,
      target,
      spend: { totalAmount: totalBeforeOffers(lines, deal.currency), currency: deal.currency },
    });
  }

  // The free units come off first; the discount takes its share of what the lines have left.
  const free = await holdBonusUnits(tx, { lines, holders, target, uses, by });
  const covered = new Set(picked?.use.coveredProductIds);
  const off = discountParts(lines, deal.currency, picked?.voucher ?? null, covered, free);

  if (picked && !takenBy(off)) throw refuse(HELD_FOR_NOTHING);

  await writeVoucherLines(tx, deal.id, lines, addParts(off, freeParts(lines, free)));
  await redeemTarget(tx, target, by);
};

/**
 * What a deal's move does to its vouchers, in the move's transaction: entering a won stage uses
 * what it holds, leaving one gives back what it used, entering a lost one lets go of what it
 * holds, and their discount comes off its lines. A deal open again takes its holders' free units
 * back once the move commits; a discount voucher is picked again by hand.
 */
export const moveDealVouchers = async (
  tx: Tx,
  deal: Deal,
  move: { from: Stage; to: Stage; by: Actor },
  afterCommit: (work: FollowUp) => void,
) => {
  const was = standingOf({ probability: move.from.probability, archivedAt: deal.archivedAt });
  const now = standingOf({ probability: move.to.probability, archivedAt: deal.archivedAt });

  if (was === now) return;

  if (now === 'won') {
    await redeemDealVouchers(tx, deal, move.by);

    return;
  }

  const target = dealTarget(deal.id);

  if (was === 'won') await returnTarget(tx, target, move.by);
  else await releaseTarget(tx, target, move.by);

  await clearLines(tx, deal.id);

  if (now === 'open') afterCommit(() => restateDealVouchersQuietly(deal.orgId, deal.id, move.by));
};

/** An open deal archived lets go of what it holds, and their discount comes off its lines. */
export const archiveDealVouchers = async (tx: Tx, dealId: string, stage: Stage, by: Actor) => {
  // A won deal keeps what it used, as it keeps its points.
  if (stage.probability === 'won') return;

  await releaseTarget(tx, dealTarget(dealId), by);
  await clearLines(tx, dealId);
};

/** A deal about to be removed gives back what it used and lets go of what it holds. */
export const removeDealVouchers = async (tx: Tx, dealId: string, by: Actor) => {
  const target = dealTarget(dealId);

  await returnTarget(tx, target, by);
  await releaseTarget(tx, target, by);
};
