import { ORPCError } from '@orpc/server';
import { and, eq, sum } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { loyaltyEntries } from '#/db/schema/loyalty.ts';
import type { Via } from '../events.ts';
import type { Owner } from '../schemas.ts';
import { settleTarget, standing, standingEntry } from '../targets.ts';
import { activeCampaign, ownerBalance } from './campaigns.service.ts';
import type { EarnTarget } from './earn.ts';
import { checkSpendRules, maxSpendMoney } from './spendRules.ts';

// Paying for a record with points under a campaign's spending rules. The amount is the whole of
// what the record pays with points, so sending it again after an edit moves only the difference.

export interface SpendRequest {
  campaignId: string;
  owner: Owner;
  target: EarnTarget;
  /** Money paid with points on this record, in the smallest unit. */
  pointsPaymentAmount: number;
  /** The record's total, which the share rule reads. */
  totalAmount: number;
}

/**
 * Points this record earned into the wallet and still holds. A purchase never pays with them:
 * refunding it would take them back from a payment that relied on them.
 */
const earnedOnTarget = async (tx: Tx, owner: Owner, walletId: string, target: EarnTarget) => {
  const [row] = await tx
    .select({ earned: sum(loyaltyEntries.points).mapWith(Number) })
    .from(loyaltyEntries)
    .where(
      and(
        eq(loyaltyEntries.walletId, walletId),
        eq(loyaltyEntries.ownerType, owner.ownerType),
        eq(loyaltyEntries.ownerId, owner.ownerId),
        eq(loyaltyEntries.targetType, target.targetType),
        eq(loyaltyEntries.targetId, target.targetId),
        eq(loyaltyEntries.action, 'add'),
        standing,
      ),
    );

  return Math.max(0, row?.earned ?? 0);
};

/** A record not saved yet (a till's open order) has paid and earned nothing. */
type Spendable = Omit<SpendRequest, 'pointsPaymentAmount' | 'target'> & {
  target: EarnTarget | null;
};

/**
 * The campaign and what this record may spend: the balance, with what the record already paid
 * with points back in it and what it earned left out.
 */
const spendable = async (tx: Tx, request: Spendable) => {
  const { campaign, wallet } = await activeCampaign(tx, request.campaignId, request.owner);
  const target = request.target;

  const current = target
    ? await standingEntry(tx, {
        walletId: wallet.id,
        owner: request.owner,
        campaignId: campaign.id,
        ...target,
        action: 'subtract',
      })
    : undefined;

  const { account, balance } = await ownerBalance(tx, request.owner, wallet.id);
  const earnedHere = target ? await earnedOnTarget(tx, request.owner, wallet.id, target) : 0;
  const alreadySpent = current ? Math.abs(current.points) : 0;

  return {
    campaign,
    wallet,
    account,
    available: Math.max(0, balance + alreadySpent - earnedHere),
  };
};

/** The points the payment costs, or BAD_REQUEST with the rule it breaks. Writes nothing. */
const checkSpend = async (tx: Tx, request: SpendRequest) => {
  const found = await spendable(tx, request);

  const points = checkSpendRules({
    rules: found.campaign.spendRules,
    paidMoney: request.pointsPaymentAmount,
    orderTotal: request.totalAmount,
    pointValue: found.wallet.pointValue,
    balance: found.available,
  });

  if (points && found.account?.status === 'frozen') {
    throw new ORPCError('BAD_REQUEST', {
      message: `Loyalty account ${found.account.number} is frozen`,
    });
  }

  return { ...found, points };
};

/** Records what the record paid with points; zero takes a standing payment back. */
export const spend = async (tx: Tx, orgId: string, request: SpendRequest, via: Via) => {
  const { campaign, wallet, points } = await checkSpend(tx, request);

  return settleTarget(tx, orgId, {
    walletId: wallet.id,
    owner: request.owner,
    campaignId: campaign.id,
    ...request.target,
    action: 'subtract',
    points,
    via,
  });
};

/**
 * The most this record may pay with points, for the paying screen to offer. What it already
 * paid counts as available, so a record being edited can keep it.
 */
export const spendLimit = async (tx: Tx, request: Spendable) => {
  const { campaign, wallet, account, available } = await spendable(tx, request);
  const step = campaign.spendRules.step;
  const common = { balance: available, pointValue: wallet.pointValue, step };

  // A frozen account never pays with points, whatever else its wallet blocks.
  if (account?.status === 'frozen') return { ...common, maxAmount: 0, blocked: 'frozen' as const };

  return {
    ...common,
    ...maxSpendMoney({
      rules: campaign.spendRules,
      orderTotal: request.totalAmount,
      pointValue: wallet.pointValue,
      balance: available,
    }),
  };
};
