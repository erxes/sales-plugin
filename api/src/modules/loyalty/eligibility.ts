import { passCoreError } from '@erxes/plugin-sdk';
import { core } from '#/core.ts';
import type { Owner, Wallet } from './schemas.ts';

/**
 * Which of the owners may earn into the wallet: all of them, or the members of its segment (a
 * view shared in core). Core checks up to 500 at once. Ask before the transaction opens.
 */
export const earners = async (
  orgId: string,
  wallet: Pick<Wallet, 'earnSegmentId'>,
  ownerIds: string[],
) => {
  if (!wallet.earnSegmentId || !ownerIds.length) return new Set(ownerIds);

  const { recordIds } = await core
    .forOrg(orgId)
    .views.matches({ viewId: wallet.earnSegmentId, recordIds: ownerIds })
    .catch(passCoreError('segments'));

  return new Set(recordIds);
};

/**
 * Whether the owner may earn into the wallet: everyone, or the members of its segment (a view
 * shared in core). Spending and refunds are never gated. Ask before the transaction opens.
 */
export const mayEarn = async (orgId: string, wallet: Pick<Wallet, 'earnSegmentId'>, owner: Owner) =>
  (await earners(orgId, wallet, [owner.ownerId])).has(owner.ownerId);
