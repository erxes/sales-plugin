import { enqueueJob } from '@erxes/plugin-sdk';
import { and, eq, inArray, isNotNull, isNull, or, type SQL, sql } from 'drizzle-orm';
import { EBARIMT_JOB } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { type CONTENT_TYPES, ebarimtReceipts } from '#/db/schema/ebarimt.ts';
import { enabledSettings } from './config.ts';

// A sale's receipts start in the sale's own transaction: the receipt row, pending, and a core
// job that sends it. Right after the sale commits the plugin sends it (`send.ts`); the job,
// a minute out, sends it again if that never happened or PosAPI was not reached, so a crash
// after the commit loses no receipt.

/** The job comes after the direct attempt and only retries what it missed. */
const RETRY_AFTER_MS = 60_000;

interface Sale {
  contentType: (typeof CONTENT_TYPES)[number];
  contentId: string;
  /** Names the sale event: the same key issues or returns once. */
  key: string;
  userId: string | null;
}

/**
 * Cancels the receipts `which` that PosAPI never issued, so no retry issues them: the sale was
 * returned or has a later receipt. Returns their ids.
 */
export const cancelUnissued = (tx: Tx, which: SQL | undefined, reason: string) =>
  tx
    .update(ebarimtReceipts)
    .set({ inactiveAt: sql`now()`, error: reason, updatedAt: sql`now()` })
    .where(
      and(
        eq(ebarimtReceipts.kind, 'put'),
        eq(ebarimtReceipts.status, 'failed'),
        isNull(ebarimtReceipts.inactiveAt),
        which,
      ),
    )
    .returning({ id: ebarimtReceipts.id });

export const RETURNED_FIRST = 'The sale was returned before its receipt was issued';

/** Queues the job that sends the receipt; one per receipt. */
const queueJob = (tx: Tx, orgId: string, receiptId: string) =>
  enqueueJob(tx, {
    orgId,
    name: EBARIMT_JOB,
    payload: { receiptId },
    runAt: new Date(Date.now() + RETRY_AFTER_MS),
    dedupeKey: receiptId,
  });

/**
 * Makes the sale's receipt, pending, and queues its job. Returns its id, or null when the key was
 * taken. Call it in the sale's transaction, once eBarimt is known to be on for the sale.
 */
export const queueReceipt = async (
  tx: Tx,
  orgId: string,
  sale: Sale & { stageId: string | null; number: string | null },
) => {
  const [receipt] = await tx
    .insert(ebarimtReceipts)
    .values({
      orgId,
      key: sale.key,
      kind: 'put',
      contentType: sale.contentType,
      contentId: sale.contentId,
      stageId: sale.stageId,
      number: sale.number,
      createdBy: sale.userId,
    })
    .onConflictDoNothing()
    .returning({ id: ebarimtReceipts.id });

  if (!receipt) return null;

  await queueJob(tx, orgId, receipt.id);

  return receipt.id;
};

/**
 * Makes a pending return for each of the sale's receipts that is issued or still being issued
 * (only `receiptId`, when given), and queues their jobs; one that failed is cancelled instead.
 * Returns the returns' ids, those made before under the same key too. Call it in the
 * transaction of the change that returns the sale.
 */
export const queueReturns = async (tx: Tx, orgId: string, sale: Sale & { receiptId?: string }) => {
  await cancelUnissued(
    tx,
    and(
      eq(ebarimtReceipts.contentType, sale.contentType),
      eq(ebarimtReceipts.contentId, sale.contentId),
      sale.receiptId ? eq(ebarimtReceipts.id, sale.receiptId) : undefined,
    ),
    RETURNED_FIRST,
  );

  if (!(await enabledSettings(tx))) return [];

  const originals = await tx
    .select({
      id: ebarimtReceipts.id,
      stageId: ebarimtReceipts.stageId,
      number: ebarimtReceipts.number,
    })
    .from(ebarimtReceipts)
    .where(
      and(
        eq(ebarimtReceipts.contentType, sale.contentType),
        eq(ebarimtReceipts.contentId, sale.contentId),
        eq(ebarimtReceipts.kind, 'put'),
        isNull(ebarimtReceipts.inactiveAt),
        or(
          eq(ebarimtReceipts.status, 'pending'),
          and(eq(ebarimtReceipts.status, 'success'), isNotNull(ebarimtReceipts.billId)),
        ),
        sale.receiptId ? eq(ebarimtReceipts.id, sale.receiptId) : undefined,
      ),
    );

  if (!originals.length) return [];

  const keyOf = (originalId: string) => `${sale.key}:${originalId}`;

  const made = await tx
    .insert(ebarimtReceipts)
    .values(
      originals.map((original) => ({
        orgId,
        key: keyOf(original.id),
        kind: 'return' as const,
        contentType: sale.contentType,
        contentId: sale.contentId,
        stageId: original.stageId,
        number: original.number,
        returnOfId: original.id,
        createdBy: sale.userId,
      })),
    )
    .onConflictDoNothing()
    .returning({ id: ebarimtReceipts.id });

  await Promise.all(made.map(({ id }) => queueJob(tx, orgId, id)));

  const all = await tx
    .select({ id: ebarimtReceipts.id })
    .from(ebarimtReceipts)
    .where(
      inArray(
        ebarimtReceipts.key,
        originals.map((original) => keyOf(original.id)),
      ),
    );

  return all.map((row) => row.id);
};
