import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { loyaltyBalances, loyaltyTierLogs, type Tier } from '#/db/schema/loyalty.ts';
import type { TierBand } from '#/db/schema/scores.ts';
import { LOYALTY_EVENTS } from '#/loyalty-manifest.ts';
import { ensureAccount, lockBalance, type LoyaltyAccount } from './accounts.service.ts';
import { publishAbout, type Via, viaColumns } from './events.ts';
import type { Owner, Wallet } from './schemas.ts';
import { tierName } from './wallets.service.ts';

/** No tier sits below every tier, so gaining one is always a move up. */
const tierDirection = (tiers: Tier[], from: string | null, to: string | null) => {
  const orderOf = (key: string | null) =>
    key ? (tiers.find((tier) => tier.key === key)?.order ?? -1) : -1;

  return orderOf(to) > orderOf(from) ? ('up' as const) : ('down' as const);
};

/** Who moved a tier, and the record it moved for. */
export interface TierVia extends Via {
  targetType?: string | null;
  targetId?: string | null;
  /** What the record was called then. */
  targetName?: string | null;
}

/**
 * The single place a tier changes: the balance holds it, the tier log keeps who moved it, and
 * the owner's timeline shows it. A change starts the "Tier changed" trigger unless `notify` is
 * off (a period reset moves everyone at once and says so with its own event).
 */
export const setAccountTier = async (
  tx: Tx,
  orgId: string,
  change: {
    account: LoyaltyAccount;
    wallet: Wallet;
    tier: string | null;
    via: TierVia;
    notify?: boolean;
  },
) => {
  const { account, wallet, tier, via } = change;

  if (wallet.archivedAt) {
    throw new ORPCError('BAD_REQUEST', { message: `Loyalty wallet "${wallet.name}" is archived` });
  }

  if (tier && !wallet.tiers.some((item) => item.key === tier && !item.deprecated)) {
    throw new ORPCError('BAD_REQUEST', { message: `"${tier}" is not a tier of ${wallet.name}` });
  }

  if (account.status === 'closed') {
    throw new ORPCError('CONFLICT', { message: `Loyalty account ${account.number} is closed` });
  }

  const balance = await lockBalance(tx, orgId, account.id, wallet.id);
  const from = balance.tier;

  if (from === tier) return { from, to: tier, changed: false };

  await tx
    .update(loyaltyBalances)
    .set({ tier, tierSince: tier ? new Date() : null })
    .where(eq(loyaltyBalances.id, balance.id));

  const direction = tierDirection(wallet.tiers, from, tier);
  const fromName = tierName(wallet, from);
  const toName = tierName(wallet, tier);
  // The timeline names the assignment that gave it, as it does for points.
  const by = via.viaType === 'assignment' && via.viaName ? ` (${via.viaName})` : '';

  await tx.insert(loyaltyTierLogs).values({
    orgId,
    accountId: account.id,
    walletId: wallet.id,
    ownerType: account.ownerType,
    ownerId: account.ownerId,
    fromTier: from,
    toTier: tier,
    direction,
    ...viaColumns(via),
    targetType: via.targetType ?? null,
    targetId: via.targetId ?? null,
    targetName: via.targetName ?? null,
  });

  await publishAbout(
    tx,
    account,
    {
      type: change.notify === false ? LOYALTY_EVENTS.tierReset : LOYALTY_EVENTS.tierChanged,
      summary: `moved ${wallet.name} tier ${direction} from ${fromName ?? 'no tier'} to ${toName ?? 'no tier'}${by}`,
      actorUserId: via.createdBy ?? undefined,
      agentKeyId: via.agentKeyId,
      payload: {
        accountId: account.id,
        walletId: wallet.id,
        walletName: wallet.name,
        fromTier: from,
        fromTierName: fromName,
        toTier: tier,
        toTierName: toName,
        direction,
      },
    },
    { targetType: via.targetType ?? null, targetId: via.targetId ?? null },
  );

  return { from, to: tier, changed: true };
};

/** One owner's tier in the wallet; `keepHigher` leaves an owner whose tier would go down. */
export const applyOwnerTier = async (
  tx: Tx,
  orgId: string,
  change: { wallet: Wallet; owner: Owner; tier: string | null; keepHigher: boolean; via: TierVia },
) => {
  const { wallet, owner } = change;

  if (wallet.ownerType !== owner.ownerType) {
    throw new ORPCError('BAD_REQUEST', {
      message: `${wallet.name} belongs to ${wallet.ownerType} owners, not ${owner.ownerType}`,
    });
  }

  const account = await ensureAccount(tx, orgId, owner);
  const current = (await lockBalance(tx, orgId, account.id, wallet.id)).tier;

  if (change.keepHigher && tierDirection(wallet.tiers, current, change.tier) === 'down') {
    return { from: current, to: current, changed: false };
  }

  return setAccountTier(tx, orgId, { account, wallet, tier: change.tier, via: change.via });
};

export type BandOutcome =
  | { tier: string }
  | { skip: 'outside-dates' | 'no-amount' | 'no-band'; amount?: number };

const isSet = (value: number | null | undefined): value is number =>
  value !== undefined && value !== null && !Number.isNaN(value);

/**
 * The tier one purchase of `amount` earns: the first band holding it, inclusive at both ends,
 * within the dates the rule runs.
 */
const tierForAmount = (
  rule: { bands: TierBand[]; startDate?: Date | null; endDate?: Date | null },
  amount: number | null,
  now = new Date(),
): BandOutcome => {
  if ((rule.startDate && now < rule.startDate) || (rule.endDate && now > rule.endDate)) {
    return { skip: 'outside-dates' };
  }

  if (amount === null || Number.isNaN(amount)) return { skip: 'no-amount' };

  const band = rule.bands.find(
    ({ min, max }) => (!isSet(min) || amount >= min) && (!isSet(max) || amount <= max),
  );

  return band ? { tier: band.tier } : { skip: 'no-band', amount };
};

/** Where two ranges meet the higher tier wins, however the bands were entered. */
export const tierForPurchase = (
  tiers: Tier[],
  rule: { bands: TierBand[]; startDate?: Date | null; endDate?: Date | null },
  amount: number | null,
  now = new Date(),
) => {
  const orderOf = (key: string) => tiers.find((tier) => tier.key === key)?.order ?? -1;

  return tierForAmount(
    { ...rule, bands: rule.bands.toSorted((a, b) => orderOf(b.tier) - orderOf(a.tier)) },
    amount,
    now,
  );
};
