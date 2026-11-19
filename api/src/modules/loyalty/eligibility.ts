import { passCoreError } from '@erxes/plugin-sdk';
import { core } from '#/core.ts';
import type { Owner, Wallet } from './schemas.ts';

/**
 * Whether the owner may earn into the wallet: everyone, or the members of its segment (a view
 * shared in core). Spending and refunds are never gated. Ask before the transaction opens.
 */
export const mayEarn = async (
  orgId: string,
  wallet: Pick<Wallet, 'earnSegmentId'>,
  owner: Owner,
) => {
  if (!wallet.earnSegmentId) return true;

  const { recordIds } = await core
    .forOrg(orgId)
    .views.matches({ viewId: wallet.earnSegmentId, recordIds: [owner.ownerId] })
    .catch(passCoreError('segments'));

  return recordIds.includes(owner.ownerId);
};
