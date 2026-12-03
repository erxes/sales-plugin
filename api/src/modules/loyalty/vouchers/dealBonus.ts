import { inArray } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { vouchers } from '#/db/schema/vouchers.ts';
import { inSequence } from '#/modules/shared.ts';
import { type BonusOffer, type Line, productsSold, spreadUnits } from './dealLines.ts';
import type { Actor } from './history.ts';
import { bonusVouchersFor, holdBonus, type OnSale } from './sales.ts';
import { type Holder, stateOf, type VoucherTarget } from './terms.ts';

// A bonus voucher gives its free units on its owner's deals by itself. Each restate gives the
// deal as many units as its lines sell and the voucher has left, so they follow the quantity.

const isBonus = ({ voucher }: OnSale) => voucher.voucherType === 'bonus';

/** The free units the deal used when it was won: they stay as they were taken. */
export const usedOffers = (uses: OnSale[]): BonusOffer[] =>
  uses
    .filter((row) => isBonus(row) && row.use.redeemedAt !== null)
    .map(({ use, voucher }) => ({
      voucherId: voucher.id,
      productId: voucher.bonusProductId ?? '',
      units: use.quantity,
    }));

/** Whether the voucher may give new units: open, unexpired and of an active campaign. */
const givesMore = ({ voucher, campaign }: Pick<OnSale, 'voucher' | 'campaign'>) =>
  campaign.status === 'active' && stateOf(voucher, campaign) !== 'expired';

/** Locks the vouchers in id order, as `settle.ts` does, so deals sharing one wait for each other. */
const lockInOrder = (tx: Tx, ids: string[]) =>
  tx
    .select({ id: vouchers.id })
    .from(vouchers)
    .where(inArray(vouchers.id, ids))
    .orderBy(vouchers.id)
    .for('update');

/**
 * Gives the open deal its holders' free units: each of their bonus vouchers for a product the
 * lines sell takes as many units as the lines and the voucher have left, oldest expiry first, and
 * one the holders no longer have, or the lines no longer sell, gives none. What the deal used
 * stays. Returns each line's free units.
 */
export const holdBonusUnits = async (
  tx: Tx,
  deal: { lines: Line[]; holders: Holder[]; target: VoucherTarget; uses: OnSale[]; by: Actor },
) => {
  const { lines, holders, target, by } = deal;
  const used = usedOffers(deal.uses);
  const fixed = new Set(used.map((offer) => offer.voucherId));

  const held = new Map(
    deal.uses
      .filter((row) => isBonus(row) && row.use.redeemedAt === null)
      .map(({ use, voucher }) => [voucher.id, use.quantity]),
  );

  const productIds = productsSold(lines);
  const seen = await bonusVouchersFor(tx, holders, productIds, target);

  const ids = [...new Set([...held.keys(), ...seen.map(({ voucher }) => voucher.id)])]
    .filter((id) => !fixed.has(id))
    .toSorted();

  if (ids.length) await lockInOrder(tx, ids);

  // Read again once locked: what another sale took meanwhile has committed.
  const offers = (ids.length ? await bonusVouchersFor(tx, holders, productIds, target) : [])
    .filter(({ voucher }) => ids.includes(voucher.id))
    .map((row) => ({
      voucherId: row.voucher.id,
      productId: row.voucher.bonusProductId ?? '',
      // One that gives no new units keeps those it gave.
      units: givesMore(row) ? row.left : Math.min(row.left, held.get(row.voucher.id) ?? 0),
    }));

  const { units, free } = spreadUnits(lines, [...used, ...offers]);

  await inSequence(
    ids.filter((id) => (units.get(id) ?? 0) !== (held.get(id) ?? 0)),
    (voucherId) =>
      holdBonus(tx, { voucherId, holders, target, quantity: units.get(voucherId) ?? 0, by }),
  );

  return free;
};
