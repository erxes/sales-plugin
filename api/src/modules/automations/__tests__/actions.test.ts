import { describe, expect, it } from 'vite-plus/test';
import { ACTIONS } from '#/automation-actions.ts';
import { EVENTS } from '#/core.ts';
import { startApp } from '#/test/app.ts';
import { clientAs, eventsOf, pipelineWith } from '#/test/client.ts';
import { runAction } from '../actions.ts';

describe('automation actions', () => {
  it('creates a deal for the run’s customer once per idempotency key', async () => {
    const client = clientAs('org-a1');
    const { stages } = await pipelineWith(client, ['Open']);
    const caller = { orgId: 'org-a1', userId: 'automation-owner' };

    const body = {
      input: {
        name: 'Follow up',
        stageId: stages[0]?.id,
        priority: 'high',
        assignedUserIds: 'agent',
        closeDate: '',
      },
      context: { subject: { type: 'customer', id: 'cust-9' } },
    };

    const first = await runAction(caller, ACTIONS.dealCreate, 'run-1:step-1', body);
    const retry = await runAction(caller, ACTIONS.dealCreate, 'run-1:step-1', body);

    expect(retry).toEqual(first);

    const { items } = await client.deals.list({});

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: first.dealId,
      name: 'Follow up',
      priority: 'high',
      assignedUserIds: ['agent'],
      customerId: 'cust-9',
      closeDate: null,
    });
    expect(
      (await eventsOf('org-a1')).filter((event) => event.type === EVENTS.dealCreated),
    ).toHaveLength(1);
  });

  it('adds a checklist with one item per line to a deal', async () => {
    const client = clientAs('org-a2');
    const { stages } = await pipelineWith(client, ['Open']);
    const deal = await client.deals.create({ stageId: stages[0]?.id ?? '', name: 'Onboard' });

    const output = await runAction({ orgId: 'org-a2', userId: 'u' }, ACTIONS.checklistCreate, 'k', {
      input: { dealId: deal.id, title: 'Setup', items: 'Call\n\nInvoice\n' },
    });

    expect(output).toMatchObject({ title: 'Setup', items: 2 });

    const [checklist] = await client.checklists.list({ dealId: deal.id });

    expect(checklist?.items.map((item) => item.content)).toEqual(['Call', 'Invoice']);
  });

  it('refuses a checklist for a deal the organisation does not have', async () => {
    const other = clientAs('org-a3');
    const { stages } = await pipelineWith(other, ['Open']);
    const deal = await other.deals.create({ stageId: stages[0]?.id ?? '', name: 'Theirs' });

    await expect(
      runAction({ orgId: 'org-a4', userId: 'u' }, ACTIONS.checklistCreate, 'k', {
        input: { dealId: deal.id, title: 'Steal' },
      }),
    ).rejects.toThrow('No such deal');
  });

  it('runs only for core', async () => {
    const app = await startApp();

    try {
      const response = await fetch(`${app.url}/api/automations/actions/${ACTIONS.dealCreate}`, {
        method: 'POST',
        headers: {
          authorization: 'Bearer forged',
          'content-type': 'application/json',
          'idempotency-key': 'k',
        },
        body: '{}',
      });

      expect(response.status).toBe(401);
    } finally {
      app.close();
    }
  });
});
