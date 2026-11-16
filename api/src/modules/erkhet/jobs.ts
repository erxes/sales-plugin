import type { PluginJobDelivery } from '@erxes/core-contract';
import { z } from 'zod';
import { logger } from '#/logger.ts';
import { runSync } from './sync.ts';

const Payload = z.object({ logId: z.string() });

/**
 * `erkhet.sync`: sends a document again when the first try never reached
 * Erkhet. Throws while Erkhet stays unreachable, so core retries the job.
 */
export const runErkhetJob = async (job: PluginJobDelivery) => {
  const payload = Payload.safeParse(job.payload);

  if (!payload.success) {
    // A malformed job never succeeds; retrying it helps nothing.
    logger.error({ jobId: job.jobId, payload: job.payload }, 'Erkhet job payload invalid');

    return;
  }

  const { log, retryable } = await runSync(job.orgId, payload.data.logId, 'job');

  if (retryable) throw new Error(`Erkhet not reached: ${log?.error ?? 'unknown error'}`);
};
