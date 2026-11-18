import { and, eq, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { ebarimtReceipts } from '#/db/schema/ebarimt.ts';
import { logger } from '#/logger.ts';
import { issueReceipt, type Outcome } from './issue.ts';
import { returnReceipt } from './return.ts';
import { cancelUnissued } from './queue.ts';

/** A receipt being sent for this long was interrupted, and may be taken again. */
const STUCK = sql`now() - interval '2 minutes'`;

/**
 * Who may take a receipt: `send` a new or interrupted one, right after its sale commits;
 * `retry` (a member sending it again) also a failed one; `job` (core's retry) also one PosAPI
 * never answered. A cancelled receipt is never taken.
 */
export type SendMode = 'send' | 'retry' | 'job';

const claimable = (mode: SendMode) => {
  const fresh = and(
    eq(ebarimtReceipts.status, 'pending'),
    or(isNull(ebarimtReceipts.sentAt), lt(ebarimtReceipts.sentAt, STUCK)),
  );

  const failed = eq(ebarimtReceipts.status, 'failed');

  const taken =
    mode === 'send'
      ? fresh
      : or(fresh, mode === 'retry' ? failed : and(failed, isNull(ebarimtReceipts.response)));

  return and(isNull(ebarimtReceipts.inactiveAt), taken);
};

/** A sale's receipts go to PosAPI in the order made: a later one waits for the earlier ones. */
const earlierUnsettled = sql`exists (
  select 1 from ${ebarimtReceipts} earlier
  where earlier.content_type = ${ebarimtReceipts.contentType}
    and earlier.content_id = ${ebarimtReceipts.contentId}
    and earlier.kind = 'put' and earlier.status in ('pending', 'failed')
    and earlier.inactive_at is null and earlier.created_at < ${ebarimtReceipts.createdAt})`;

/** The sale's earlier receipts that failed: the later one replaces them. */
const replacedBy = (
  id: string,
) => sql`(${ebarimtReceipts.contentType}, ${ebarimtReceipts.contentId}) =
  (select content_type, content_id from ${ebarimtReceipts} later where later.id = ${id} and later.kind = 'put')
  and ${ebarimtReceipts.createdAt} < (select created_at from ${ebarimtReceipts} later where later.id = ${id})`;

/** Takes the receipt for one send, so two never send it at once; null when it isn't free. */
const claim = (orgId: string, id: string, mode: SendMode) =>
  withOrg(orgId, async (tx) => {
    await cancelUnissued(tx, replacedBy(id), 'Replaced by a later receipt before it was issued');

    const [receipt] = await tx
      .update(ebarimtReceipts)
      .set({ status: 'pending', error: null, sentAt: sql`now()`, updatedAt: sql`now()` })
      .where(
        and(
          eq(ebarimtReceipts.id, id),
          claimable(mode),
          or(ne(ebarimtReceipts.kind, 'put'), sql`not ${earlierUnsettled}`),
        ),
      )
      .returning();

    return receipt ?? null;
  });

/**
 * Sends the receipt or its return to PosAPI, once: a receipt another send holds, or one
 * already settled, is left alone. Call it after the sale committed, never inside a transaction.
 */
export const sendReceipt = async (orgId: string, id: string, mode: SendMode): Promise<Outcome> => {
  const receipt = await claim(orgId, id, mode);

  if (!receipt) {
    // Another send has it: the job comes back in case that one never finishes.
    const [current] = await withOrg(orgId, (tx) =>
      tx.select().from(ebarimtReceipts).where(eq(ebarimtReceipts.id, id)),
    );

    return { receipt: current ?? null, retryable: mode === 'job' && current?.status === 'pending' };
  }

  return receipt.kind === 'put' ? issueReceipt(orgId, receipt) : returnReceipt(orgId, receipt);
};

/** Sends the receipts right after their sale committed, logging what went wrong. */
export const sendQuietly = async (orgId: string, ids: string[]) => {
  await Promise.all(
    ids.map((id) =>
      sendReceipt(orgId, id, 'send').catch((error: unknown) => {
        logger.error(
          { err: error, orgId, receiptId: id },
          'eBarimt receipt not sent; the job retries',
        );
      }),
    ),
  );
};
