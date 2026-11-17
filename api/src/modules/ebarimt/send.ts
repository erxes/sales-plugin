import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { ebarimtReceipts } from '#/db/schema/ebarimt.ts';
import { logger } from '#/logger.ts';
import { issueReceipt, type Outcome } from './issue.ts';
import { returnReceipt } from './return.ts';

/** A receipt being sent for this long was interrupted, and may be taken again. */
const STUCK = sql`now() - interval '2 minutes'`;

/**
 * Who may take a receipt: `send` a new or interrupted one, right after its sale commits;
 * `retry` (a member sending it again) and `job` (core's retry) also a failed one.
 */
export type SendMode = 'send' | 'retry' | 'job';

const claimable = (mode: SendMode) => {
  const fresh = and(
    eq(ebarimtReceipts.status, 'pending'),
    or(isNull(ebarimtReceipts.sentAt), lt(ebarimtReceipts.sentAt, STUCK)),
  );

  return mode === 'send' ? fresh : or(fresh, eq(ebarimtReceipts.status, 'failed'));
};

/** Takes the receipt for one send, so two never send it at once; null when it isn't free. */
const claim = (orgId: string, id: string, mode: SendMode) =>
  withOrg(orgId, async (tx) => {
    const [receipt] = await tx
      .update(ebarimtReceipts)
      .set({ status: 'pending', error: null, sentAt: sql`now()`, updatedAt: sql`now()` })
      .where(and(eq(ebarimtReceipts.id, id), claimable(mode)))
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
