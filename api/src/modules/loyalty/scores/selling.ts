import { ORPCError } from '@orpc/server';
import type { Tx } from '#/db/client.ts';
import type { TierBand } from '#/db/schema/scores.ts';
import { logger } from '#/logger.ts';
import { type FollowUp, runInOrg } from '#/orpc.ts';
import type { Via } from '../events.ts';
import { requalifyOwners } from '../qualify/run.ts';
import type { Owner } from '../schemas.ts';
import { refundTarget } from '../targets.ts';
import { applyOwnerTier, type TierVia, tierForPurchase } from '../tiers.ts';
import { activeWallet } from '../wallets.service.ts';
import { earn, type EarnTarget, prepareEarn } from './earn.ts';
import {
  type DealForPoints,
  dealForPoints,
  dealOwner,
  dealPurchase,
  type OrderForPoints,
  orderForPoints,
  orderOwner,
  orderPointPayments,
  orderPurchase,
} from './purchases.ts';
import { walletAmounts } from './pointPayments.ts';
import {
  type DealRule,
  dealRules,
  placeOfStage,
  pointsAt,
  type StagePlace,
  tierAt,
} from './rules.service.ts';
import type { Purchase } from './schemas.ts';
import { spend, spentWallets } from './spend.ts';

// What deals and POS orders ask of loyalty. Paying with points is checked and written in the
// record's own transaction, so a payment the rules refuse never saves. Earning reads core
// (which products a campaign covers), so it follows once the record has committed.

/** The tier a purchase's amount sets in the wallet; never given back, the next purchase sets it. */
export const applyPurchaseTier = async (
  tx: Tx,
  orgId: string,
  rule: { walletId: string; bands: TierBand[]; onlyUpgrade: boolean },
  owner: Owner,
  totalAmount: number,
  via: TierVia,
) => {
  const wallet = await activeWallet(tx, rule.walletId);
  const outcome = tierForPurchase(wallet.tiers, { bands: rule.bands }, totalAmount);

  if ('skip' in outcome) return { changed: false, skip: outcome.skip };

  return applyOwnerTier(tx, orgId, {
    wallet,
    owner,
    tier: outcome.tier,
    keepHigher: rule.onlyUpgrade,
    via,
  });
};

/** Runs `work` for each item, one after another: each locks and moves the balance the next reads. */
const inSequence = <T>(items: T[], work: (item: T) => Promise<unknown>) =>
  items.reduce<Promise<unknown>>((done, item) => done.then(() => work(item)), Promise.resolve());

interface EarnWork {
  owner: Owner;
  target: EarnTarget;
  purchase: Purchase;
  campaignIds: string[];
  tier: { walletId: string; bands: TierBand[]; onlyUpgrade: boolean; targetName: string } | null;
  via: Via;
}

/** Earns under each campaign and sets the tier; asks core first, then writes in one transaction. */
const earnAll = async (orgId: string, work: EarnWork) => {
  const requests = work.campaignIds.map((campaignId) => ({
    campaignId,
    owner: work.owner,
    purchase: work.purchase,
    target: work.target,
  }));

  const prepared = await Promise.all(requests.map((request) => prepareEarn(orgId, request)));

  await runInOrg(orgId, async (tx) => {
    await inSequence(
      requests.flatMap((request, index) => {
        const ready = prepared[index];

        return ready ? [{ request, ready }] : [];
      }),
      ({ request, ready }) => earn(tx, orgId, request, ready, work.via),
    );

    if (work.tier) {
      await applyPurchaseTier(tx, orgId, work.tier, work.owner, work.purchase.totalAmount, {
        ...work.via,
        ...work.target,
        targetName: work.tier.targetName,
      });
    }
  });
};

/** Earning that follows a committed change: a failure is logged with what it was for. */
const earnQuietly = (orgId: string, read: (tx: Tx) => Promise<EarnWork | null>) =>
  runInOrg(orgId, read)
    .then((work) => (work ? earnAll(orgId, work) : undefined))
    .catch((error: unknown) => {
      logger.warn({ err: error, orgId }, 'Loyalty points not earned');
    });

/** A deal as it was before a change: its stage, customer and payments. */
export interface DealBefore {
  stageId: string;
  customerId: string | null;
  payments: Record<string, number>;
}

/** What the deal pays from each wallet now and paid before, where the two differ. */
const changedPointPayments = (
  payments: Record<string, number>,
  before: Record<string, number> | undefined,
) => {
  const now = walletAmounts(Object.entries(payments));
  const was = walletAmounts(Object.entries(before ?? {}));

  return [...new Set([...now.keys(), ...was.keys()])]
    .map((walletId) => ({
      walletId,
      amount: now.get(walletId) ?? 0,
      before: was.get(walletId) ?? 0,
    }))
    .filter((payment) => payment.amount !== payment.before);
};

/** How tier logs and timelines name the deal. */
const dealName = (deal: DealForPoints) => deal.name || (deal.number ? `#${deal.number}` : deal.id);

/**
 * Tiers that follow purchases count won deals and the points earned. Once the deal, and what it
 * earned, have committed, its customers are requalified: the one it has and the one it had.
 */
const requalifyDealCustomers = (
  orgId: string,
  change: { via: Via; deal: DealForPoints; customerIds: (string | null)[] },
  afterCommit: (work: FollowUp) => void,
) => {
  const owners = [...new Set(change.customerIds)].flatMap((ownerId) =>
    ownerId ? [{ ownerType: 'customer' as const, ownerId }] : [],
  );

  if (!owners.length) return;

  const { deal, via } = change;
  const target = { targetType: 'deal' as const, targetId: deal.id, targetName: dealName(deal) };

  afterCommit(() => requalifyOwners(orgId, { owners, via, target }));
};

/** A saved deal: as it is, as it was, and what the loyalty rules ask where it stands. */
interface DealChange {
  via: Via;
  deal: DealForPoints;
  before: DealBefore | undefined;
  /** Where a moved deal stood; null when it stayed. */
  from: StagePlace | null;
  rules: DealRule[];
  now: ReturnType<typeof pointsAt>;
}

/**
 * The points a saved deal moves. Entering a refund stage gives everything back; elsewhere the
 * point payments that changed are paid (leaving a refund stage pays them again), and in an
 * earning stage the deal's purchase is restated, so edits count.
 */
const moveDealPoints = async (
  tx: Tx,
  orgId: string,
  { via, deal, before, from, rules, now }: DealChange,
  afterCommit: (work: FollowUp) => void,
) => {
  const leftRefund = from ? pointsAt(rules, from).refunds : false;
  const target = { targetType: 'deal' as const, targetId: deal.id };

  if (now.refunds) {
    // Entering it gives everything back; while there nothing is paid or earned.
    if (from && !leftRefund) {
      await refundTarget(tx, orgId, target, via, 'Deal moved to a refund stage');
    }

    return;
  }

  const owner = dealOwner(deal);

  const spends = changedPointPayments(deal.payments, leftRefund ? {} : before?.payments);

  if (!owner && spends.some((payment) => payment.amount > 0)) {
    throw new ORPCError('BAD_REQUEST', { message: 'Attach a customer to pay with points' });
  }

  // Nobody to pay or earn for until a customer is attached; the next save does.
  if (!owner) return;

  await inSequence(spends, (payment) =>
    spend(
      tx,
      orgId,
      {
        walletId: payment.walletId,
        owner,
        target,
        pointsPaymentAmount: payment.amount,
        totalAmount: deal.totalAmount,
      },
      via,
    ),
  );

  const tierRule = tierAt(rules, deal);

  if (!now.earns.length && !tierRule) return;

  afterCommit(() =>
    earnQuietly(orgId, async (read) => {
      const current = await dealForPoints(read, deal.id);

      return {
        owner,
        target,
        purchase: await dealPurchase(read, current),
        campaignIds: now.earns,
        tier: tierRule?.walletId
          ? {
              walletId: tierRule.walletId,
              bands: tierRule.bands,
              onlyUpgrade: tierRule.onlyUpgrade,
              targetName: dealName(current),
            }
          : null,
        via,
      };
    }),
  );
};

/**
 * What a saved deal asks of loyalty: the points it moves, then its customers' tiers where a
 * won deal or earned points count. `before` is undefined for a new deal.
 */
export const syncDealPoints = async (
  tx: Tx,
  orgId: string,
  via: Via,
  dealId: string,
  before: DealBefore | undefined,
  afterCommit: (work: FollowUp) => void,
) => {
  const deal = await dealForPoints(tx, dealId);
  const rules = await dealRules(tx);
  const moved = before !== undefined && before.stageId !== deal.stageId;
  const from = moved ? await placeOfStage(tx, before.stageId) : null;
  const now = pointsAt(rules, deal);

  await moveDealPoints(tx, orgId, { via, deal, before, from, rules, now }, afterCommit);

  const wasWon = moved
    ? from?.probability === 'won'
    : before !== undefined && deal.probability === 'won';

  if (deal.probability === 'won' || wasWon || now.earns.length > 0 || now.refunds) {
    requalifyDealCustomers(
      orgId,
      { via, deal, customerIds: [deal.customerId, before?.customerId ?? null] },
      afterCommit,
    );
  }
};

/** A deal's lines changed: its purchase is restated where it earns. A failure is logged. */
export const restateDealPointsQuietly = (orgId: string, dealId: string, via: Via) =>
  runInOrg(orgId, async (tx, afterCommit) => {
    const deal = await dealForPoints(tx, dealId);

    await syncDealPoints(tx, orgId, via, dealId, deal, afterCommit);
  }).catch((error: unknown) => {
    logger.warn({ err: error, orgId, dealId }, 'Deal points not restated');
  });

/**
 * A deal about to be removed gives back what it earned and was paid with; its customer's tiers
 * are requalified once it is gone.
 */
export const refundRemovedDeal = async (
  tx: Tx,
  orgId: string,
  { dealId, via }: { dealId: string; via: Via },
  afterCommit: (work: FollowUp) => void,
) => {
  const deal = await dealForPoints(tx, dealId);

  await refundTarget(tx, orgId, { targetType: 'deal', targetId: dealId }, via, 'Deal removed');
  requalifyDealCustomers(orgId, { via, deal, customerIds: [deal.customerId] }, afterCommit);
};

/**
 * The points a pushed order moves: a returned one gives everything back; a paid one records
 * what it paid with points and restates what it earns, so a push repeated changes nothing.
 * Each step on its own: one refused must not stop the others.
 */
const moveOrderPoints = async (orgId: string, order: OrderForPoints, via: Via) => {
  const step = (what: string, work: (tx: Tx) => Promise<unknown>) =>
    runInOrg(orgId, work).catch((error: unknown) => {
      logger.warn({ err: error, orgId, orderId: order.id }, `POS order points not ${what}`);
    });

  const owner = orderOwner(order);
  const target = { targetType: 'pos_order' as const, targetId: order.id };

  if (order.status === 'return') {
    await step('refunded', (tx) => refundTarget(tx, orgId, target, via, 'POS order returned'));

    return;
  }

  if (!owner) return;

  await step('spent', (tx) => spendOrderPoints(tx, orgId, order.id, via));

  if (!order.earnCampaignId && !order.earnTier) return;

  await earnQuietly(orgId, async (tx) => ({
    owner,
    target,
    purchase: await orderPurchase(tx, order),
    campaignIds: order.earnCampaignId ? [order.earnCampaignId] : [],
    tier: order.earnTier ? { ...order.earnTier, targetName: `POS #${order.number}` } : null,
    via,
  }));
};

/**
 * What a POS order pushed by its till asks of loyalty, after the order commits: the points it
 * moves, then its buyer's tiers where paid orders or earned points count. The till's sale
 * stands either way.
 */
export const syncOrderPoints = async (orgId: string, orderId: string) => {
  const order = await runInOrg(orgId, (tx) => orderForPoints(tx, orderId)).catch(
    (error: unknown) => {
      logger.warn({ err: error, orgId, orderId }, 'POS order points not read');

      return null;
    },
  );

  if (!order?.paidAt) return;

  const owner = orderOwner(order);
  const via: Via = { createdBy: order.userId };

  await moveOrderPoints(orgId, order, via);

  if (!owner) return;

  await requalifyOwners(orgId, {
    owners: [owner],
    via,
    target: { targetType: 'pos_order', targetId: order.id, targetName: `POS #${order.number}` },
  });
};

/**
 * Records what the order paid from each wallet, and nothing from a wallet it stands paid from
 * but no longer pays with, so a payment taken off the order gives its points back.
 */
export const spendOrderPoints = async (tx: Tx, orgId: string, orderId: string, via: Via) => {
  const order = await orderForPoints(tx, orderId);
  const owner = orderOwner(order);

  if (!owner || !order.paidAt || order.status === 'return') return;

  const target = { targetType: 'pos_order' as const, targetId: order.id };
  const payments = orderPointPayments(order);
  const listed = new Set(payments.map((payment) => payment.walletId));

  const taken = (await spentWallets(tx, owner, target))
    .filter((walletId) => !listed.has(walletId))
    .map((walletId) => ({ walletId, amount: 0 }));

  await inSequence([...payments, ...taken], (payment) =>
    spend(
      tx,
      orgId,
      {
        walletId: payment.walletId,
        owner,
        target,
        pointsPaymentAmount: payment.amount,
        totalAmount: order.totalAmount,
      },
      via,
    ),
  );
};
