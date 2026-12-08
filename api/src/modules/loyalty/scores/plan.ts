import type { Tx } from '#/db/client.ts';
import type { PaymentType } from '#/db/schema/pipelines.ts';
import type { TierBand } from '#/db/schema/scores.ts';
import type { PointOwner } from '../schemas.ts';
import {
  dealContacts,
  dealOf,
  dealOwner,
  dealPointContacts,
  dealPurchase,
  madeByOrder,
  orderOf,
  orderPointOwner,
  orderPurchase,
} from './purchases.ts';
import { programAmounts } from './pointPayments.ts';
import { dealRules, pointsAt, tierAt } from './rules.service.ts';
import type { Purchase } from './schemas.ts';
import { rowsOf, type Target } from './standing.ts';

// What a deal or POS order stands for in loyalty now, read from the record (and whom its points
// name): whose points, what it pays from each programme, the campaigns it earns under, the tier
// its amount sets. The record is the source of truth: a restate makes core match this.

export interface Plan {
  /**
   * Whose points: a deal's customer, else its company; an order's buyer. A contact the record no
   * longer names, with no one in their place, keeps what they paid and earned on it.
   */
  owner: PointOwner | null;
  /**
   * Every contact the record has, as `owner` reads them: what one of them earned stands, as an
   * automation earned it.
   */
  contacts: PointOwner[];
  /** It stands for nothing now: at a refund stage, returned, unpaid, or gone. */
  cleared: boolean;
  /** The record is gone. */
  gone: boolean;
  /** Money it pays from each programme. */
  spends: { programId: string; amount: number }[];
  /** Its pipeline's or POS's payment types, whose rules say what points may pay. */
  types: PaymentType[];
  /** The sale's total, which a payment type's share rule reads. */
  totalAmount: number;
  /** The campaigns it earns under where it stands; others it earned stand as they are. */
  earns: string[];
  purchase: Purchase;
  /** The tier its amount sets, by bands of a programme's tiers. */
  tier: { programId: string; bands: TierBand[]; onlyUpgrade: boolean } | null;
}

const GONE: Plan = {
  owner: null,
  contacts: [],
  cleared: true,
  gone: true,
  spends: [],
  types: [],
  totalAmount: 0,
  earns: [],
  purchase: { totalAmount: 0, paidAmount: 0, items: [] },
  tier: null,
};

const amountsOf = (payments: Iterable<readonly [string, number]>) =>
  [...programAmounts(payments)].map(([programId, amount]) => ({ programId, amount }));

/**
 * A deal: its stage's rules say what it earns or takes back. A deal a POS order made earns nothing
 * and sets no tier: the order earned for the purchase.
 */
const dealPlan = async (tx: Tx, dealId: string): Promise<Plan> => {
  const deal = await dealOf(tx, dealId);

  if (!deal) return GONE;

  const rules = await dealRules(tx);
  const at = pointsAt(rules, deal);
  const tierRule = tierAt(rules, deal);
  const earning = !(await madeByOrder(tx, dealId));
  const rows = await rowsOf(tx, { targetType: 'deal', targetId: dealId });
  const contacts = dealPointContacts(deal, rows);

  return {
    owner: dealOwner(contacts),
    contacts: dealContacts(contacts),
    cleared: at.refunds,
    gone: false,
    spends: amountsOf(Object.entries(deal.payments)),
    types: deal.paymentTypes,
    totalAmount: deal.totalAmount,
    earns: earning ? at.earns : [],
    purchase: await dealPurchase(tx, deal),
    tier:
      earning && tierRule?.programId
        ? {
            programId: tierRule.programId,
            bands: tierRule.bands,
            onlyUpgrade: tierRule.onlyUpgrade,
          }
        : null,
  };
};

/** A POS order once paid: its buyer earns under its POS's campaign; a return clears it. */
const orderPlan = async (tx: Tx, orderId: string): Promise<Plan> => {
  const order = await orderOf(tx, orderId);

  if (!order) return GONE;

  const owner = orderPointOwner(
    order,
    await rowsOf(tx, { targetType: 'pos_order', targetId: orderId }),
  );

  return {
    owner,
    contacts: owner ? [owner] : [],
    cleared: !order.paidAt || order.status === 'return',
    gone: false,
    spends: amountsOf(order.paidAmounts.map(({ type, amount }) => [type, amount] as const)),
    types: order.paymentTypes,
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
  plan.owner && !plan.cleared ? plan.spends.filter((spend) => spend.amount > 0) : [];
