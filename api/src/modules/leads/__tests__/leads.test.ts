import type * as Sdk from '@erxes/plugin-sdk';
import { PluginJobDelivery } from '@erxes/core-contract';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { startApp } from '#/test/app.ts';
import { clientAs, eventsOf, pipelineWith } from '#/test/client.ts';
import {
  addCompany,
  addCustomer,
  contactUpdates,
  coreContact,
  setContactsDown,
} from '#/test/fake-core.ts';

// Core signs each job; here the token `core` stands for a valid signature.
vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();
  const contract = await import('@erxes/core-contract');

  return {
    ...sdk,
    verifyCoreJob: async (authorization: string | undefined, body: string) => {
      if (authorization !== 'Bearer core') throw new Error('invalid signature');

      return contract.PluginJobDelivery.parse(JSON.parse(body));
    },
  };
});

const app = await startApp();

afterAll(app.close);

const Job = z.object({
  id: z.number(),
  name: z.string(),
  payload: z.record(z.string(), z.unknown()),
});

/** Core delivering each job the plugin queued, once; the statuses it got back. */
const runJobs = async (orgId: string, attempt = 1) => {
  const jobs = await withOrg(orgId, async (tx) =>
    z
      .array(Job)
      .parse(
        (await tx.execute(sql`select id, name, payload from test_core_jobs order by id`)).rows,
      ),
  );

  const statuses: number[] = [];

  for (const job of jobs) {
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

    statuses.push(response.status);
  }

  return statuses;
};

const converted = async (orgId: string) =>
  (await eventsOf(orgId)).filter((event) => event.type === 'sales.lead.converted');

/** An organisation with a New → Won pipeline, a lead person and a lead company. */
const setUp = async () => {
  const orgId = `org-leads-${crypto.randomUUID()}`;
  const client = clientAs(orgId);
  const { stages } = await pipelineWith(client, ['New', 'Won']);
  const [fresh, won] = stages;
  const lead = addCustomer(orgId, { firstName: 'Bold', state: 'lead' });
  const company = addCompany(orgId, 'Nomin LLC', null, 'lead');

  return { orgId, client, newId: fresh?.id ?? '', wonId: won?.id ?? '', lead, company };
};

describe('a won deal makes its leads customers', () => {
  it('converts the deal’s customer and company as it enters the won stage', async () => {
    const { orgId, client, newId, wonId, lead, company } = await setUp();

    const deal = await client.deals.create({
      stageId: newId,
      name: 'Fleet',
      customerId: lead.id,
      companyId: company.id,
    });

    expect(contactUpdates(orgId)).toEqual([]);

    await client.deals.move({ id: deal.id, stageId: wonId });

    expect(coreContact(orgId, 'customer', lead.id)?.state).toBe('customer');
    expect(coreContact(orgId, 'company', company.id)?.state).toBe('customer');
    expect(await converted(orgId)).toMatchObject([
      {
        summary: 'Bold became a customer: deal Fleet won',
        subjectId: lead.id,
        entityType: 'sales.deal',
        entityId: deal.id,
        payload: { dealId: deal.id, contactType: 'customer', contactId: lead.id },
      },
      { summary: 'Nomin LLC became a customer: deal Fleet won', subjectId: company.id },
    ]);
    // The queued job finds nothing left to do.
    expect(await runJobs(orgId)).toEqual([204]);
    expect(contactUpdates(orgId)).toHaveLength(2);
    expect(await converted(orgId)).toHaveLength(2);
  });

  it('converts a deal created straight in the won stage, and leaves customers alone', async () => {
    const { orgId, client, wonId, lead } = await setUp();
    const customer = addCustomer(orgId, { firstName: 'Saraa' });

    await client.deals.create({ stageId: wonId, name: 'Walk-in', customerId: lead.id });
    await client.deals.create({ stageId: wonId, name: 'Repeat', customerId: customer.id });

    expect(contactUpdates(orgId)).toEqual([{ type: 'customer', id: lead.id, state: 'customer' }]);
  });

  it('keeps the move when core is down and converts when the job retries', async () => {
    const { orgId, client, newId, wonId, lead } = await setUp();
    const deal = await client.deals.create({ stageId: newId, name: 'Fleet', customerId: lead.id });

    setContactsDown(orgId, true);
    await expect(client.deals.move({ id: deal.id, stageId: wonId })).resolves.toMatchObject({
      stageId: wonId,
    });
    expect(await runJobs(orgId)).toEqual([500]);

    setContactsDown(orgId, false);

    expect(await runJobs(orgId, 2)).toEqual([204]);
    expect(coreContact(orgId, 'customer', lead.id)?.state).toBe('customer');
    expect(await converted(orgId)).toHaveLength(1);
  });

  it('converts nobody when the deal left the won stage before the job ran', async () => {
    const { orgId, client, newId, wonId, lead } = await setUp();
    const deal = await client.deals.create({ stageId: newId, name: 'Fleet', customerId: lead.id });

    setContactsDown(orgId, true);
    await client.deals.move({ id: deal.id, stageId: wonId });
    await client.deals.move({ id: deal.id, stageId: newId });
    setContactsDown(orgId, false);

    expect(await runJobs(orgId)).toEqual([204]);
    expect(coreContact(orgId, 'customer', lead.id)?.state).toBe('lead');
  });
});

describe('a paid POS order makes its buyer a customer', () => {
  it('converts the buyer once the order is paid', async () => {
    const { orgId, client, lead } = await setUp();
    const { token } = await client.pos.create({ name: 'Till' });

    const order = {
      id: 'o1',
      number: 'N-1',
      createdAt: '2026-11-10T02:15:00Z',
      type: 'take',
      buyerType: 'customer',
      buyerId: lead.id,
      lines: [{ productId: 'p-tea', name: 'Tea', quantity: 1, unitPrice: 300_000 }],
    };

    expect((await app.callPos(token, '/orders', { orders: [order] })).status).toBe(200);
    expect(coreContact(orgId, 'customer', lead.id)?.state).toBe('lead');

    const paid = { ...order, paidAt: '2026-11-10T02:30:00Z', cashAmount: 300_000 };

    expect((await app.callPos(token, '/orders', { orders: [paid] })).status).toBe(200);
    expect(coreContact(orgId, 'customer', lead.id)?.state).toBe('customer');
    expect(await converted(orgId)).toMatchObject([
      {
        summary: 'Bold became a customer: POS order N-1 paid',
        subjectId: lead.id,
        entityType: 'sales.pos_order',
      },
    ]);
    // Pushed again, and the job: still one conversion.
    await app.callPos(token, '/orders', { orders: [paid] });

    expect(await runJobs(orgId)).toEqual([204]);
    expect(contactUpdates(orgId)).toHaveLength(1);
  });
});
