import { verifyCoreJob } from '@erxes/plugin-sdk';
import express, { type Router } from 'express';
import { config, PLUGIN } from '#/config.ts';
import { LEAD_JOB } from '#/core.ts';
import { logger } from '#/logger.ts';
import { convertLeads, LeadJobPayload } from './convert.ts';

/** `POST /api/jobs/leads.convert`: core delivers the job and retries until it answers 2xx. */
export const jobsRouter = (): Router => {
  const router = express.Router();

  router.post(
    `/jobs/${LEAD_JOB}`,
    express.text({ type: '*/*', limit: '16kb' }),
    async (req, res) => {
      const body = typeof req.body === 'string' ? req.body : '';

      const job = await verifyCoreJob(req.headers.authorization, body, {
        coreUrl: config.coreUrl,
        plugin: PLUGIN,
      }).catch(() => null);

      if (!job) {
        res.sendStatus(401);

        return;
      }

      const payload = LeadJobPayload.safeParse(job.payload);

      if (!payload.success) {
        // A malformed job never succeeds; retrying it helps nothing.
        logger.error({ jobId: job.jobId, payload: job.payload }, 'lead job payload invalid');
        res.sendStatus(204);

        return;
      }

      try {
        await convertLeads(job.orgId, payload.data);
        res.sendStatus(204);
      } catch (error) {
        logger.error(
          { err: error, jobId: job.jobId, attempt: job.attempt, orgId: job.orgId, ...payload.data },
          'leads not converted',
        );
        res.sendStatus(500);
      }
    },
  );

  return router;
};
