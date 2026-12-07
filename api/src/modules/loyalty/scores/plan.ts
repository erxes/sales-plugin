import type { Tx } from '#/db/client.ts';
import type { TierBand } from '#/db/schema/scores.ts';
import type { Owner } from '../schemas.ts';
import {
  dealOf,
  dealOwners,
  dealPurchase,
  madeByOrder,
  orderOf,
  orderOwners,
  orderPointPayments,
  orderPurchase,
} from './purchases.ts';
import { walletAmounts } from './pointPayments.ts';
import { dealRules, pointsAt, tierAt } from './rules.service.ts';
import type { Purchase } from './schemas.ts';
import type { Target } from './settlements.ts';

// What a deal or POS order stands for in loyalty now, read from the record alone: whose points,
// what it pays from each wallet, the campaigns it earns under, the tier its amount sets. The
// record is the source of truth: a restate makes core match this.

export interface Plan {
  /**
   * Whose points, one per owner type: a deal's customer and company, an order's buyer. A key
   * moves the points of the one its wallet holds (`ownerIn`).
   */
  owners: Owner[];
  /** It stands for nothing now: at a refund stage, returned, unpaid, or gone. */
  cleared: boolean;
  /**
   * A POS order not pushed paid yet: the points its till took are the till's until it pushes the
   * sale or gives them back, or until `TILL_HOLD_MS` passes.
   */
  atTill: boolean;
  /** Money it pays from each wallet. */
  spends: { walletId: string; amount: number }[];
  /** The sale's total, which a wallet's share rule reads. */
  totalAmount: number;
  /** The campaigns it earns under where it stands; others it earned stand as they are. */
  earns: string[];
  purchase: Purchase;
  /** The tier its amount sets, by bands of a wallet's tiers. */
  tier: { walletId: string; bands: TierBand[]; onlyUpgrade: boolean } | null;
}

const GONE: Plan = {
  owners: [],
  cleared: true,
  atTill: false,
  spends: [],
  totalAmount: 0,
  earns: [],
  purchase: { totalAmount: 0, paidAmount: 0, items: [] },
  tier: null,
};

const amountsOf = (payments: Iterable<readonly [string, number]>) =>
  [...walletAmounts(payments)].map(([walletId, amount]) => ({ walletId, amount }));

/**
 * A deal: its customer pays and earns, or its company in a company wallet; its stage's rules say
 * what it earns or takes back. A deal a POS order made earns nothing and sets no tier: the order
 * earned for the purchase.
 */
const dealPlan = async (tx: Tx, dealId: string): Promise<Plan> => {
  const deal = await dealOf(tx, dealId);

  if (!deal) return GONE;

  const rules = await dealRules(tx);
  const at = pointsAt(rules, deal);
  const tierRule = tierAt(rules, deal);
  const earning = !(await madeByOrder(tx, dealId));

  return {
    owners: dealOwners(deal),
    cleared: at.refunds,
    atTill: false,
    spends: amountsOf(Object.entries(deal.payments)),
    totalAmount: deal.totalAmount,
    earns: earning ? at.earns : [],
    purchase: await dealPurchase(tx, deal),
    tier:
      earning && tierRule?.walletId
        ? { walletId: tierRule.walletId, bands: tierRule.bands, onlyUpgrade: tierRule.onlyUpgrade }
        : null,
  };
};

/**
 * A POS order once paid: its buyer pays and earns under its POS's campaign; a return clears it.
 * One not pushed yet is at its till, under the id it takes once pushed (`tillOrderId`).
 */
const orderPlan = async (tx: Tx, orderId: string): Promise<Plan> => {
  const order = await orderOf(tx, orderId);

  if (!order) return { ...GONE, atTill: true };

  return {
    owners: orderOwners(order),
    cleared: !order.paidAt || order.status === 'return',
    atTill: !order.paidAt,
    spends: orderPointPayments(order),
    totalAmount: order.totalAmount,
    earns: order.earnCampaignId ? [order.earnCampaignId] : [],
    purchase: await orderPurchase(tx, order),
    tier: order.earnTier,
  };
};

export const planOf = (tx: Tx, target: Target) =>
  target.targetType === 'deal' ? dealPlan(tx, target.targetId) : orderPlan(tx, target.targetId);

/** What the record pays with points now: nothing without an owner, or once it stands cleared. */
export const spendsOf = (plan: Plan) =>
  plan.owners.length && !plan.cleared ? plan.spends.filter((spend) => spend.amount > 0) : [];
