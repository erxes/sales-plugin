import { PluginJobDelivery } from '@erxes/core-contract';
import { LOYALTY_ASSIGN_JOB } from '#/loyalty-manifest.ts';
import type { startApp } from '#/test/app.ts';
import type { clientAs } from '#/test/client.ts';
import { addCustomer } from '#/test/fake-core.ts';
import { addView } from '#/test/fake-views.ts';
import { deliverJobs } from '#/test/jobs.ts';

// What the assignment tests share: customers in a segment, an assignment's input, and core
// delivering the `loyalty.assign` jobs. Each test file mocks `verifyCoreJob` to take `Bearer core`.

type App = Awaited<ReturnType<typeof startApp>>;

type Client = ReturnType<typeof clientAs>;

export type AssignmentInput = Parameters<Client['loyaltyAssignments']['create']>[0];

/** `count` customers named `<prefix> 1`, `<prefix> 2`, … */
export const customersIn = (orgId: string, count: number, prefix = 'Customer') =>
  Array.from({ length: count }, (_, index) =>
    addCustomer(orgId, { firstName: `${prefix} ${String(index + 1)}` }),
  );

/** A segment: a shared view of customers in core holding them; push to `ids` to add one. */
export const segmentOf = (orgId: string, customers: { id: string }[]) => {
  const view = addView(
    orgId,
    'customer',
    customers.map(({ id }) => id),
  );

  return { id: view.id, ids: view.filter.recordIds };
};

/** Points to everyone in the segment, once; `fields` change it. */
export const pointsTo = (
  segmentId: string,
  programId: string,
  fields: Partial<AssignmentInput> = {},
): AssignmentInput => ({
  title: 'Welcome bonus',
  ownerType: 'customer',
  audience: 'segment',
  segmentId,
  reward: 'points',
  programId,
  points: 500,
  ...fields,
});

/** A voucher of the campaign to each of `owners`, picked customers, once; `fields` change it. */
export const voucherTo = (
  voucherCampaignId: string,
  owners: { id: string }[],
  fields: Partial<AssignmentInput> = {},
): AssignmentInput => ({
  title: 'Welcome voucher',
  ownerType: 'customer',
  audience: 'owners',
  ownerIds: owners.map(({ id }) => id),
  reward: 'voucher',
  voucherCampaignId,
  ...fields,
});

/**
 * Core delivering the assignment jobs queued in the organisation until no new one is queued: each
 * batch queues the next. Jobs delivered before come again, as a retry would.
 */
export const drain = async (app: App, orgId: string, delivered = 0): Promise<number[]> => {
  const statuses = await deliverJobs(app, orgId, LOYALTY_ASSIGN_JOB);

  return statuses.length > delivered ? drain(app, orgId, statuses.length) : statuses;
};

/** Core's hourly delivery of `loyalty.assign`, with no step: it starts what is due. */
export const tick = async (app: App, orgId: string) => {
  const delivery = PluginJobDelivery.parse({
    jobId: `cron-${String(Date.now())}`,
    orgId,
    name: LOYALTY_ASSIGN_JOB,
    attempt: 1,
    payload: {},
  });

  const response = await fetch(`${app.url}/api/jobs/${LOYALTY_ASSIGN_JOB}`, {
    method: 'POST',
    headers: { authorization: 'Bearer core', 'content-type': 'application/json' },
    body: JSON.stringify(delivery),
  });

  return response.status;
};
