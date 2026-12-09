import type { PluginJobDelivery } from '@erxes/core-contract';
import { enqueueJob, passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { core, EBARIMT_RECORD_JOB } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { ebarimtReceipts } from '#/db/schema/ebarimt.ts';
import { logger } from '#/logger.ts';

// Core keeps the organisation's one register of eBarimt receipts. Sales sends its own (a deal's,
// and a POS till's from its shop's PosAPI), so it records each one that went through there
// (`ebarimt.recordReceipt`), after the transaction that settled it commits. A job made in that
// transaction records it again while core is out of reach; the receipt's key makes a retry
// answer the record core kept first.

/** The job comes after the direct attempt and only retries what it missed. */
const RETRY_AFTER_MS = 60_000;

type Receipt = typeof ebarimtReceipts.$inferSelect;

/** In the transaction that settles the receipt: the job that records it if the direct try misses. */
export const queueRecord = (tx: Tx, orgId: string, receiptId: string) =>
  enqueueJob(tx, {
    orgId,
    name: EBARIMT_RECORD_JOB,
    payload: { receiptId },
    runAt: new Date(Date.now() + RETRY_AFTER_MS),
    dedupeKey: `record:${receiptId}`,
  });

/** Core did not answer: recording it again may go through. */
const unreachable = (error: unknown) =>
  !(error instanceof ORPCError) || error.status >= 500 || error.code === 'SERVICE_UNAVAILABLE';

const text = (value: string | null) => value?.trim() || undefined;

const Request = z.record(z.string(), z.unknown());

/** The receipt as core records it: whose it is, who it is for, its amounts and PosAPI's answer. */
const recordedOf = (receipt: Receipt, previousId: string | null) => ({
  kind: receipt.kind,
  status: 'success' as const,
  buyerType: receipt.type ?? 'B2C_RECEIPT',
  customerTin: text(receipt.customerTin),
  customerName: text(receipt.customerName),
  consumerNo: text(receipt.consumerNo),
  totalAmount: receipt.totalAmount,
  totalVat: receipt.totalVat,
  totalCityTax: receipt.totalCityTax,
  billId: text(receipt.billId),
  billDate: text(receipt.billDate),
  lottery: text(receipt.lottery),
  qrData: text(receipt.qrData),
  request: Request.safeParse(receipt.request).data,
  response: receipt.response ?? undefined,
  referenceType: receipt.contentType,
  referenceId: receipt.contentId,
  // The number people know the deal or order by: core's activity finds the receipt by it.
  referenceNumber: text(receipt.number),
  dedupeKey: receipt.key,
  settingsId: receipt.ebarimtId ?? undefined,
  previousId: previousId ?? undefined,
});

/**
 * Records the issued receipt or return in core's register, the receipt it returns or replaces
 * first; answers core's id, or null when there is nothing to record. Throws while core is out of
 * reach. Call it outside a transaction.
 */
export const recordReceipt = async (orgId: string, id: string): Promise<string | null> => {
  const [receipt] = await withOrg(orgId, (tx) =>
    tx.select().from(ebarimtReceipts).where(eq(ebarimtReceipts.id, id)),
  );

  // Only one PosAPI took is in the register: a failure stays sales' to send again.
  if (receipt?.status !== 'success') return null;

  if (receipt.coreReceiptId) return receipt.coreReceiptId;

  const earlierId = receipt.returnOfId ?? receipt.replacesId;
  const previousId = earlierId ? await recordReceipt(orgId, earlierId) : null;

  // A return of a receipt core never had leaves it nothing to cancel.
  if (receipt.kind === 'return' && !previousId) return null;

  const recorded = await core
    .forOrg(orgId)
    .ebarimt.recordReceipt(recordedOf(receipt, previousId))
    .catch(passCoreError('eBarimt'));

  await withOrg(orgId, (tx) =>
    tx
      .update(ebarimtReceipts)
      .set({ coreReceiptId: recorded.receipt.id })
      .where(eq(ebarimtReceipts.id, id)),
  );

  return recorded.receipt.id;
};

/**
 * Records the receipts right after the transaction that settled them commits. Core out of reach
 * leaves them to their jobs; a receipt core refuses is logged, as no retry changes its answer.
 */
export const recordQuietly = async (orgId: string, ids: string[]) => {
  await Promise.all(
    ids.map((id) =>
      recordReceipt(orgId, id).catch((error: unknown) => {
        if (unreachable(error)) {
          logger.warn({ err: error, orgId, receiptId: id }, 'eBarimt receipt not in core yet');
        } else {
          logger.error({ err: error, orgId, receiptId: id }, 'core refused the eBarimt receipt');
        }
      }),
    ),
  );
};

const Payload = z.object({ receiptId: z.string() });

/** `ebarimt.record`: records a receipt the direct try missed; throws while core stays unreachable. */
export const runRecordJob = async (job: PluginJobDelivery) => {
  const payload = Payload.safeParse(job.payload);

  if (!payload.success) {
    logger.error({ jobId: job.jobId, payload: job.payload }, 'eBarimt record job payload invalid');

    return;
  }

  try {
    await recordReceipt(job.orgId, payload.data.receiptId);
  } catch (error) {
    if (unreachable(error)) throw error;

    logger.error(
      { err: error, orgId: job.orgId, receiptId: payload.data.receiptId },
      'core refused the eBarimt receipt',
    );
  }
};
