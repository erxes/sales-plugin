import { passCoreError } from '@erxes/plugin-sdk';
import { core } from '#/core.ts';
import type { Program } from './programs.ts';
import type { PointOwner } from './schemas.ts';
import { rankOf } from './scores/bands.ts';

// Tiers sales sets in core, in programmes without thresholds: a deal's or POS order's tier rule,
// an assignment's tier reward and the set-tier automation.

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

    if (rankOf(program.tiers, held) >= rankOf(program.tiers, tier)) return held;
  }

  const { balance } = await core
    .forOrg(orgId)
    .loyalty.setTier({ programId: program.id, ...owner, tier })
    .catch(passCoreError('loyalty'));

  return balance.tier;
};
