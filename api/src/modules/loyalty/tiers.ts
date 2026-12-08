import { passCoreError } from '@erxes/plugin-sdk';
import { core } from '#/core.ts';
import type { Program } from './programs.ts';
import type { PointOwner } from './schemas.ts';

// Tiers sales sets in core, in programmes without thresholds: a deal's or POS order's tier rule,
// an assignment's tier reward and the set-tier automation.

/** A tier's place in the programme, lowest first; no tier, or one it no longer has, is below all. */
export const rankOf = (program: Pick<Program, 'tiers'>, key: string | null) =>
  program.tiers.findIndex((tier) => tier.key === key);

/** The tier the owner holds in the programme now. */
export const ownerTier = async (orgId: string, program: Pick<Program, 'id'>, owner: PointOwner) => {
  const { data } = await core
    .forOrg(orgId)
    .loyalty.balance({ ...owner, programId: program.id })
    .catch(passCoreError('loyalty'));

  return data[0]?.tier ?? null;
};

interface TierSet {
  program: Program;
  owner: PointOwner;
  /** The tier's key; null clears it. */
  tier: string | null;
  /** Only raise it: an owner holding this tier or a higher one keeps theirs. */
  onlyUp: boolean;
}

/**
 * Sets the owner's tier in core; the same tier again changes nothing. With `onlyUp` a tier as
 * high or higher stays, as read just before. Answers the tier the owner holds after.
 */
export const setOwnerTier = async (orgId: string, { program, owner, tier, onlyUp }: TierSet) => {
  if (onlyUp) {
    const held = await ownerTier(orgId, program, owner);

    if (rankOf(program, held) >= rankOf(program, tier)) return held;
  }

  const { balance } = await core
    .forOrg(orgId)
    .loyalty.setTier({ programId: program.id, ...owner, tier })
    .catch(passCoreError('loyalty'));

  return balance.tier;
};
