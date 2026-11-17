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

/**
 * Core delivering each job the plugin queued in the organisation (only `name`'s, when given), in
 * the order queued; the statuses it got back. Signed `Bearer core`: the test file mocks
 * `verifyCoreJob` to take it.
 */
export const deliverJobs = async (app: App, orgId: string, name?: string, attempt = 1) => {
  const jobs = await withOrg(orgId, async (tx) =>
    z.array(Job).parse(
      (
        await tx.execute(
          sql`select id, name, payload from test_core_jobs
              where ${name ?? null}::text is null or name = ${name ?? null} order by id`,
        )
      ).rows,
    ),
  );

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

    return response.status;
  };

  // One at a time, in the order queued.
  return jobs.reduce<Promise<number[]>>(
    async (done, job) => [...(await done), await deliver(job)],
    Promise.resolve([]),
  );
};
