import { passCoreError } from '@erxes/plugin-sdk';
import { and, eq } from 'drizzle-orm';
import { core } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { loyaltyTierSets, type SettledTarget } from '#/db/schema/loyalty.ts';
import type { Owner } from './schemas.ts';
import type { Wallet } from './wallets.ts';

// Tiers sales sets in core: a deal's or POS order's tier rule, and an assignment's tier reward.

interface TierSet {
  wallet: Wallet;
  owner: Owner;
  /** The tier's key; null clears it. */
  tier: string | null;
  /** Only raise it: a tier the owner holds that is as high or higher stays. */
  onlyUp: boolean;
  /** The record the tier is for, as core's tier history names it. */
  target: { targetType: string; targetId: string };
}

/**
 * Sets the owner's tier in core; the same tier again changes nothing. With `onlyUp` core changes
 * it only to a tier above the one the owner holds, decided under the balance's lock, so a higher
 * tier a member or another record set meanwhile stays. Answers the tier the owner holds after.
 */
export const setOwnerTier = async (
  orgId: string,
  { wallet, owner, tier, onlyUp, target }: TierSet,
) => {
  const { balance } = await core
    .forOrg(orgId)
    .loyalty.setTier({ walletId: wallet.id, ...owner, tier, onlyUp, ...target })
    .catch(passCoreError('loyalty'));

  return balance.tier;
};

/** The tier the owner holds in the wallet now. */
export const ownerTier = async (orgId: string, wallet: Wallet, owner: Owner) => {
  const { data } = await core
    .forOrg(orgId)
    .loyalty.balance({ ...owner, walletId: wallet.id })
    .catch(passCoreError('loyalty'));

  return data[0]?.tier ?? null;
};

/** A record's tier rule's key: the record, the wallet and the owner. */
interface RuleKey extends Owner {
  targetType: SettledTarget;
  targetId: string;
  walletId: string;
}

const t = loyaltyTierSets;

const keyIs = (key: RuleKey) =>
  and(
    eq(t.targetType, key.targetType),
    eq(t.targetId, key.targetId),
    eq(t.walletId, key.walletId),
    eq(t.ownerType, key.ownerType),
    eq(t.ownerId, key.ownerId),
  );

/** The tier the record's rule last set the owner; undefined before it set one. */
export const lastRuleTier = (orgId: string, key: RuleKey) =>
  withOrg(orgId, async (tx) => {
    const [row] = await tx.select({ tier: t.tier }).from(t).where(keyIs(key));

    return row;
  });

/** Keeps the tier the record's rule set the owner. */
export const keepRuleTier = (orgId: string, key: RuleKey, tier: string | null) =>
  withOrg(orgId, (tx) =>
    tx
      .insert(t)
      .values({ ...key, orgId, tier })
      .onConflictDoUpdate({
        target: [t.orgId, t.targetType, t.targetId, t.walletId, t.ownerType, t.ownerId],
        set: { tier, updatedAt: new Date() },
      }),
  );
