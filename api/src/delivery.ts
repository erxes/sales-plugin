import type { PluginJobDelivery } from '@erxes/core-contract';
import { verifyCoreEvent, verifyCoreJob } from '@erxes/plugin-sdk';
import express, { type Router } from 'express';
import { config, PLUGIN } from '#/config.ts';
import {
  CATALOG_EVENTS,
  EBARIMT_JOB,
  EBARIMT_RECORD_JOB,
  ERKHET_JOB,
  LEAD_JOB,
  PAPA_REFRESH_JOB,
  PAPA_SEND_JOB,
  POS_STOCK_JOB,
  PAYMENT_EVENTS,
  PRODUCT_EVENTS,
  UNITS_JOB,
  UNIT_EVENTS,
} from '#/core.ts';
import { logger } from '#/logger.ts';
import { LOYALTY_ASSIGN_JOB, LOYALTY_POINTS_JOB, LOYALTY_REFUND_JOB } from '#/loyalty-manifest.ts';
import { keepAccountingResponse } from '#/modules/accounting/responses.ts';
import { forgetDeletedContact } from '#/modules/contacts/deleted.ts';
import { followMergedContact } from '#/modules/contacts/merged.ts';
import { applyInvoiceEvent } from '#/modules/deals/invoices.ts';
import { runEbarimtJob } from '#/modules/ebarimt/jobs.ts';
import { runRecordJob } from '#/modules/ebarimt/register.ts';
import { sendCatalogChange } from '#/modules/erkhet/catalog.ts';
import { runErkhetJob } from '#/modules/erkhet/jobs.ts';
import { runLeadJob } from '#/modules/leads/jobs.ts';
import { runAssignJob } from '#/modules/loyalty/assignments/run.ts';
import { runRefundJob } from '#/modules/loyalty/buying.ts';
import { runPointsJob } from '#/modules/loyalty/scores/jobs.ts';
import { runAutoSendJob } from '#/modules/papa/autoSend.ts';
import { runRefreshJob } from '#/modules/papa/refresh.ts';
import { productChanged } from '#/modules/pos/client/revision.ts';
import { runStockJob } from '#/modules/pos/stock.ts';
import { resyncUnits } from '#/modules/teams/sync.ts';

const verify = { coreUrl: config.coreUrl, plugin: PLUGIN };

/** Each job in the manifest, by name. */
const JOBS = new Map<string, (job: PluginJobDelivery) => Promise<void>>([
  [LEAD_JOB, runLeadJob],
  [UNITS_JOB, (job) => resyncUnits(job.orgId)],
  [ERKHET_JOB, runErkhetJob],
  [EBARIMT_JOB, runEbarimtJob],
  [EBARIMT_RECORD_JOB, runRecordJob],
  [LOYALTY_POINTS_JOB, runPointsJob],
  [LOYALTY_REFUND_JOB, runRefundJob],
  [LOYALTY_ASSIGN_JOB, runAssignJob],
  [POS_STOCK_JOB, runStockJob],
  [PAPA_SEND_JOB, runAutoSendJob],
  [PAPA_REFRESH_JOB, runRefreshJob],
]);

/** The raw body text: core signs it, so it is checked before it is parsed. */
const rawBody = express.text({ type: '*/*', limit: '64kb' });

const textOf = (body: unknown) => (typeof body === 'string' ? body : '');

/**
 * What core delivers, signed with its keys, retrying until it gets a 2xx:
 * `POST /api/jobs/<name>` for the manifest's jobs, `POST /api/events` for its subscriptions.
 */
export const deliveryRouter = (): Router => {
  const router = express.Router();

  router.post('/jobs/:name', rawBody, async (req, res) => {
    const job = await verifyCoreJob(req.headers.authorization, textOf(req.body), verify).catch(
      () => null,
    );

    if (!job) {
      res.sendStatus(401);

      return;
    }

    const run = job.name === req.params.name ? JOBS.get(job.name) : undefined;

    if (!run) {
      res.sendStatus(404);

      return;
    }

    try {
      await run(job);
      res.sendStatus(204);
    } catch (error) {
      logger.error(
        { err: error, job: job.name, jobId: job.jobId, attempt: job.attempt, orgId: job.orgId },
        'job failed',
      );
      res.sendStatus(500);
    }
  });

  router.post('/events', rawBody, async (req, res) => {
    const event = await verifyCoreEvent(req.headers.authorization, textOf(req.body), verify).catch(
      () => null,
    );

    if (!event) {
      res.sendStatus(401);

      return;
    }

    try {
      // Any change to a branch or department: the copy follows core's whole list.
      if (event.type.startsWith(UNIT_EVENTS)) await resyncUnits(event.organizationId);

      // A deleted customer or company: deals and POS orders drop the link.
      await forgetDeletedContact(event);

      // Merged customers or companies: what named the others names the kept one.
      await followMergedContact(event);

      // An online invoice paid, refunded or ended: its deal's payment follows.
      if (event.type.startsWith(PAYMENT_EVENTS)) await applyInvoiceEvent(event);

      // Accounting posted a deal or POS order: its answer stays on the record.
      await keepAccountingResponse(event);

      // A product changed, its price or its category: the POSes' tills pull their menus again.
      if (event.type.startsWith(PRODUCT_EVENTS)) await productChanged(event.organizationId);

      // A product, customer or company changed: Erkhet gets the change when it is on.
      if (CATALOG_EVENTS.some((prefix) => event.type.startsWith(prefix))) {
        await sendCatalogChange(event);
      }

      res.sendStatus(204);
    } catch (error) {
      logger.error(
        { err: error, eventId: event.id, type: event.type, orgId: event.organizationId },
        'event not handled',
      );
      res.sendStatus(500);
    }
  });

  return router;
};
