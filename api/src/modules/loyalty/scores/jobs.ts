import type { PluginJobDelivery } from '@erxes/core-contract';
import { enqueueJob } from '@erxes/plugin-sdk';
import { z } from 'zod';
import { type Tx, withOrg } from '#/db/client.ts';
import { SALE_TARGETS } from '#/db/schema/loyalty.ts';
import { LOYALTY_POINTS_JOB } from '#/loyalty-manifest.ts';
import { logger } from '#/logger.ts';
import { Id } from '#/modules/shared.ts';
import { restate } from './restate.ts';
import type { Target } from './standing.ts';

// A record's points follow it from a job: queued in the transaction that changes the record, so
// it exists exactly when the change commits, and delivered by core until it lands.

const Payload = z.object({ targetType: z.enum(SALE_TARGETS), targetId: Id });

/** In the record's transaction: its points are restated once it commits (or no earlier than `runAt`). */
export const queueRestate = (tx: Tx, orgId: string, target: Target, runAt?: Date) =>
  enqueueJob(tx, { orgId, name: LOYALTY_POINTS_JOB, payload: { ...target }, runAt });

/** After a change that committed on its own (a deal's lines): its points are restated by a job. */
export const queueRestateQuietly = (orgId: string, target: Target) =>
  withOrg(orgId, (tx) => queueRestate(tx, orgId, target)).catch((error: unknown) => {
    logger.error({ err: error, orgId, ...target }, 'loyalty restate not queued');
  });

/** `loyalty.points`: restates one record; throws while core is out of reach, so core retries. */
export const runPointsJob = async (job: PluginJobDelivery) => {
  const payload = Payload.safeParse(job.payload);

  if (!payload.success) {
    logger.error({ jobId: job.jobId, payload: job.payload }, 'loyalty points job payload invalid');

    return;
  }

  await restate(job.orgId, payload.data);
};
