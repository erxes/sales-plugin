import type { PluginJobDelivery } from '@erxes/core-contract';
import { logger } from '#/logger.ts';
import { convertLeads, LeadJobPayload } from './convert.ts';

/** `leads.convert`: what a won deal or paid POS order left to convert. */
export const runLeadJob = async (job: PluginJobDelivery) => {
  const payload = LeadJobPayload.safeParse(job.payload);

  if (!payload.success) {
    // A malformed job never succeeds; retrying it helps nothing.
    logger.error({ jobId: job.jobId, payload: job.payload }, 'lead job payload invalid');

    return;
  }

  await convertLeads(job.orgId, payload.data);
};
