import type { PluginJobDelivery } from '@erxes/core-contract';
import { z } from 'zod';
import { logger } from '#/logger.ts';
import { sendReceipt } from './send.ts';

const Payload = z.object({ receiptId: z.string() });

/**
 * `ebarimt.send`: sends a receipt or return the direct attempt missed. Throws while PosAPI or
 * core stays unreachable, or while the receipt a return waits for is still being issued, so
 * core retries the job.
 */
export const runEbarimtJob = async (job: PluginJobDelivery) => {
  const payload = Payload.safeParse(job.payload);

  if (!payload.success) {
    // A malformed job never succeeds; retrying it helps nothing.
    logger.error({ jobId: job.jobId, payload: job.payload }, 'eBarimt job payload invalid');

    return;
  }

  const { receipt, retryable } = await sendReceipt(job.orgId, payload.data.receiptId, 'job');

  if (retryable) throw new Error(`eBarimt receipt not settled: ${receipt?.error ?? 'pending'}`);
};
