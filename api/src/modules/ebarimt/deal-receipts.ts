import type { Tx } from '#/db/client.ts';
import type { FollowUp } from '#/orpc.ts';
import { stageAction } from './config.ts';
import { queueReceipt, queueReturns } from './queue.ts';
import { sendQuietly } from './send.ts';

/**
 * When the deal has just entered a stage that issues or returns eBarimt receipts, makes them in
 * the deal's transaction and sends them once it commits. One stage entry acts once.
 */
export const queueDealReceipt = async (
  tx: Tx,
  { orgId, userId }: { orgId: string; userId: string },
  deal: { id: string; number: string | null; stageId: string; stageChangedAt: Date },
  afterCommit: (work: FollowUp) => void,
) => {
  const action = await stageAction(tx, deal.stageId);

  if (!action) return;

  const sale = {
    contentType: 'deal' as const,
    contentId: deal.id,
    key: `deal:${deal.id}:${deal.stageId}:${deal.stageChangedAt.toISOString()}`,
    userId,
  };

  const ids =
    action.kind === 'put'
      ? [await queueReceipt(tx, orgId, { ...sale, stageId: deal.stageId, number: deal.number })]
      : await queueReturns(tx, orgId, sale);

  const queued = ids.filter((id) => id !== null);

  if (queued.length) afterCommit(() => sendQuietly(orgId, queued));
};
