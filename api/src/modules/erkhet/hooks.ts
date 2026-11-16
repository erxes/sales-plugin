import { eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { erkhetStageConfigs } from '#/db/schema/erkhet.ts';
import type { FollowUp } from '#/orpc.ts';
import { enabledSettings, posConfigOf } from './config.ts';
import { ACTIONS } from './documents.ts';
import { queueSync, sendQuietly } from './sync.ts';

// Where sales' own changes ask Erkhet for a document: a deal entering a stage
// that sends deals, a POS order paid or returned on a POS that sends orders.

const ACTION_OF = { sale: ACTIONS.sale, move: ACTIONS.move, return: ACTIONS.return } as const;

/**
 * When the deal has just entered a stage that sends it to Erkhet, makes the
 * sync log and sends it once the transaction commits. A deal created in a
 * stage has no sale to return yet, so a return stage skips it.
 */
export const queueDealErkhet = async (
  tx: Tx,
  { orgId, userId }: { orgId: string; userId: string },
  deal: { id: string; stageId: string; stageChangedAt: Date },
  afterCommit: (work: FollowUp) => void,
  entered: 'created' | 'moved',
) => {
  if (!(await enabledSettings(tx))) return;

  const [config] = await tx
    .select({ kind: erkhetStageConfigs.kind })
    .from(erkhetStageConfigs)
    .where(eq(erkhetStageConfigs.stageId, deal.stageId));

  if (!config || (entered === 'created' && config.kind === 'return')) return;

  const logId = await queueSync(tx, {
    key: `deal:${deal.id}:${deal.stageId}:${deal.stageChangedAt.toISOString()}`,
    contentType: 'deal',
    contentId: deal.id,
    stageId: deal.stageId,
    action: ACTION_OF[config.kind],
    createdBy: userId,
  });

  if (logId) afterCommit(() => sendQuietly(orgId, logId));
};

/** What a saved POS order asks of Erkhet: its sale once paid, its return once returned. */
export type PosErkhetAction = 'paid' | 'returned';

/** Makes the POS order's sync log in its transaction; send it with `sendQuietly` after. */
export const queuePosErkhet = async (
  tx: Tx,
  posId: string,
  orderId: string,
  action: PosErkhetAction,
  userId: string | null,
) => {
  if (!(await posConfigOf(tx, posId))) return null;

  return queueSync(tx, {
    key: `pos_order:${orderId}:${action}`,
    contentType: 'pos_order',
    contentId: orderId,
    action: action === 'paid' ? ACTIONS.sale : ACTIONS.return,
    createdBy: userId,
  });
};
