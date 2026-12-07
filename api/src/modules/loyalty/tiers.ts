import { passCoreError } from '@erxes/plugin-sdk';
import { and, eq, sql } from 'drizzle-orm';
import { core } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { loyaltyTierSets, type SettledTarget } from '#/db/schema/loyalty.ts';
import type { Owner } from './schemas.ts';
import { tierOrder, type Wallet } from './wallets.ts';

// Tiers sales sets in core: a deal's or POS order's tier rule, and an assignment's tier reward.

interface TierSet {
  wallet: Wallet;
  owner: Owner;
  /** The tier's key; null clears it. */
  tier: string | null;
  /** Keep a higher tier the owner holds. */
  onlyUp: boolean;
  /** The record the tier is for, as core's tier history names it. */
  target: { targetType: string; targetId: string };
}

/**
 * Sets the owner's tier unless they hold it, or a higher one with `onlyUp`. Core's setTier takes
 * no expected tier, so sales reads and sets under a lock of its own per owner and wallet: two of
 * its restates or batches never both read one tier and set over each other. The transaction holds
 * only the lock, and writes nothing. Answers the tier the owner held, and whether it changed.
 */
export const setOwnerTier = (orgId: string, { wallet, owner, tier, onlyUp, target }: TierSet) =>
  withOrg(orgId, async (tx) => {
    const lock = `sales.loyalty_tier:${wallet.id}:${owner.ownerType}:${owner.ownerId}`;

    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${lock}, 0))`);

    const loyalty = core.forOrg(orgId).loyalty;

    const { data } = await loyalty
      .balance({ ...owner, walletId: wallet.id })
      .catch(passCoreError('loyalty'));

    const held = data[0]?.tier ?? null;

    if (held === tier || (onlyUp && tierOrder(wallet, held) > tierOrder(wallet, tier))) {
      return { held, set: false };
    }

    await loyalty
      .setTier({ walletId: wallet.id, ...owner, tier, ...target })
      .catch(passCoreError('loyalty'));

    return { held, set: true };
  });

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
