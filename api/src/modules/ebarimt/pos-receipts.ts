import { eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import type { RECEIPT_KINDS } from '#/db/schema/ebarimt.ts';
import { pos } from '#/db/schema/pos.ts';
import { queueReceipt, queueReturns } from './queue.ts';

/** What a saved POS order asks of eBarimt: a receipt once paid, a return once returned. */
export type PosReceiptAction = (typeof RECEIPT_KINDS)[number];

/**
 * Makes the POS order's receipt, or the returns of its receipts, in the order's transaction.
 * Returns their ids, to send with `sendQuietly` once it commits. A receipt needs a POS that
 * issues them.
 */
export const queuePosReceipt = async (
  tx: Tx,
  { orgId, posId }: { orgId: string; posId: string },
  order: { id: string; number: string; userId: string | null },
  action: PosReceiptAction,
) => {
  const sale = {
    contentType: 'pos_order' as const,
    contentId: order.id,
    key: `pos_order:${order.id}:${action === 'put' ? 'paid' : 'returned'}`,
    userId: order.userId,
  };

  if (action === 'return') return queueReturns(tx, orgId, sale);

  const [till] = await tx
    .select({ issueEbarimt: pos.issueEbarimt })
    .from(pos)
    .where(eq(pos.id, posId));

  // Whether core has an eBarimt config for it is asked once the order commits (`issue.ts`).
  if (!till?.issueEbarimt) return [];

  const id = await queueReceipt(tx, orgId, { ...sale, stageId: null, number: order.number });

  return id ? [id] : [];
};
