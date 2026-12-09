import { PluginJobDelivery } from '@erxes/core-contract';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import type { startApp } from './app.ts';

type App = Awaited<ReturnType<typeof startApp>>;

const Job = z.object({
  id: z.number(),
  name: z.string(),
  payload: z.record(z.string(), z.unknown()),
});

/** The jobs core got a 2xx for: as its queue does, it never delivers them again (`deliverQueued`). */
const delivered = new Set<number>();

/**
 * Core delivering each job the plugin queued in the organisation (only `name`'s, when given), in
 * the order queued; the statuses it got back. Signed `Bearer core`: the test file mocks
 * `verifyCoreJob` to take it. `queued` delivers only the jobs no delivery got through yet.
 */
export const deliverJobs = async (
  app: App,
  orgId: string,
  name?: string,
  attempt = 1,
  queued = false,
) => {
  const all = await withOrg(orgId, async (tx) =>
    z.array(Job).parse(
      (
        await tx.execute(
          sql`select id, name, payload from test_core_jobs
              where ${name ?? null}::text is null or name = ${name ?? null} order by id`,
        )
      ).rows,
    ),
  );

  const jobs = queued ? all.filter((job) => !delivered.has(job.id)) : all;

  const deliver = async (job: z.infer<typeof Job>) => {
    const delivery = PluginJobDelivery.parse({
      jobId: String(job.id),
      orgId,
      name: job.name,
      attempt,
      payload: job.payload,
    });

    const response = await fetch(`${app.url}/api/jobs/${job.name}`, {
      method: 'POST',
      headers: { authorization: 'Bearer core', 'content-type': 'application/json' },
      body: JSON.stringify(delivery),
    });

    if (response.ok) delivered.add(job.id);

    return response.status;
  };

  // One at a time, in the order queued.
  return jobs.reduce<Promise<number[]>>(
    async (done, job) => [...(await done), await deliver(job)],
    Promise.resolve([]),
  );
};

/**
 * Core delivering a job to the organisation now, as its cron does a scheduled one (no payload),
 * or its queue one beside another; the status it got back.
 */
export const deliverScheduled = async (
  app: App,
  orgId: string,
  name: string,
  payload: Record<string, unknown> = {},
) => {
  const delivery = PluginJobDelivery.parse({
    jobId: `${name}:${Date.now()}:${crypto.randomUUID()}`,
    orgId,
    name,
    attempt: 1,
    payload,
  });

  const response = await fetch(`${app.url}/api/jobs/${name}`, {
    method: 'POST',
    headers: { authorization: 'Bearer core', 'content-type': 'application/json' },
    body: JSON.stringify(delivery),
  });

  return response.status;
};

/**
 * Core's queue delivering the organisation's `name` jobs that never got through yet, once each,
 * in the order queued; the statuses it got back.
 */
export const deliverQueued = (app: App, orgId: string, name: string, attempt = 1) =>
  deliverJobs(app, orgId, name, attempt, true);
