import type * as Sdk from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { ACCOUNTING_RESPONDED } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { deals } from '#/db/schema/deals.ts';
import { DEAL_FIELDS_TYPE } from '#/fields.ts';
import { startApp } from '#/test/app.ts';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { addField } from '#/test/fake-fields.ts';

// Core signs events; here the token `core` stands for a valid signature.
vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();

  return {
    ...sdk,
    verifyCoreEvent: async (authorization: string | undefined | null, body: string) => {
      if (authorization !== 'Bearer core') throw new Error('invalid signature');

      return sdk.DeliveredEvent.parse(JSON.parse(body));
    },
  };
});

const app = await startApp();

afterAll(app.close);

/** Accounting's answer as core delivers it to `/api/events`. */
const respond = (orgId: string, payload: Record<string, unknown>, source = 'accounting') => {
  const at = new Date().toISOString();

  return fetch(`${app.url}/api/events`, {
    method: 'POST',
    headers: { authorization: 'Bearer core', 'content-type': 'application/json' },
    body: JSON.stringify({
      id: crypto.randomUUID(),
      type: ACCOUNTING_RESPONDED,
      organizationId: orgId,
      createdAt: at,
      data: {
        id: crypto.randomUUID(),
        source,
        type: ACCOUNTING_RESPONDED,
        version: 1,
        subjectType: null,
        subjectId: null,
        entityType: null,
        entityId: null,
        actorType: 'plugin',
        actorId: null,
        agentKeyId: null,
        payload,
        summary: null,
        link: null,
        occurredAt: at,
        createdAt: at,
      },
    }),
  });
};

describe("accounting's answer after it posts a sale", () => {
  it('goes into the deal property it names, keeping the others, however often it arrives', async () => {
    const orgId = 'org-acc1';
    const client = clientAs(orgId);
    const { stages } = await pipelineWith(client, ['Won']);

    const deal = await client.deals.create({ stageId: stages[0]?.id ?? '', name: 'Laptop' });

    // An answer another integration already wrote on the row.
    await withOrg(orgId, (tx) =>
      tx
        .update(deals)
        .set({ properties: { note: 'keep me' } })
        .where(eq(deals.id, deal.id)),
    );

    const answer = { contentType: 'deal', contentId: deal.id, responseFieldId: 'accounting' };

    expect((await respond(orgId, { ...answer, message: 'Deal has no products' })).status).toBe(204);
    expect((await respond(orgId, { ...answer, message: 'success' })).status).toBe(204);
    expect((await respond(orgId, { ...answer, message: 'success' })).status).toBe(204);

    await expect(client.deals.get({ id: deal.id })).resolves.toMatchObject({
      properties: { note: 'keep me', accounting: 'success' },
    });
  });

  it("shows as the value of the deal field accounting's settings picked", async () => {
    const orgId = 'org-acc4';
    const client = clientAs(orgId);
    const { stages } = await pipelineWith(client, ['Won']);
    // The field a member defined on deals in core; accounting's settings store its id.
    const field = addField(orgId, DEAL_FIELDS_TYPE);
    const deal = await client.deals.create({ stageId: stages[0]?.id ?? '', name: 'Laptop' });

    expect(
      (
        await respond(orgId, {
          contentType: 'deal',
          contentId: deal.id,
          responseFieldId: field.id,
          message: 'Account 510100 not found',
        })
      ).status,
    ).toBe(204);

    await expect(client.deals.properties({ id: deal.id })).resolves.toEqual({
      [field.id]: 'Account 510100 not found',
    });
  });

  it("goes on the POS order as its accounting response, and only accounting's counts", async () => {
    const orgId = 'org-acc2';
    const client = clientAs(orgId);
    const { token } = await client.pos.create({ name: 'Till' });

    await app.callPos(token, '/orders', {
      orders: [
        {
          id: 'o1',
          number: 'N-1',
          createdAt: '2026-11-14T02:00:00Z',
          paidAt: '2026-11-14T02:05:00Z',
          status: 'complete',
          cashAmount: 5_000,
          lines: [{ productId: 'p-tea', name: 'Tea', quantity: 1, unitPrice: 5_000 }],
        },
      ],
    });

    const {
      items: [order],
    } = await client.posOrders.list({});

    const answer = { contentType: 'pos_order', contentId: order?.id };

    expect((await respond(orgId, { ...answer, message: 'success' })).status).toBe(204);
    expect((await respond(orgId, { ...answer, message: 'forged' }, 'other')).status).toBe(204);

    await expect(client.posOrders.get({ id: order?.id ?? '' })).resolves.toMatchObject({
      accountingResponse: 'success',
    });
  });

  it('refuses an answer it cannot read, so core keeps it to look at', async () => {
    expect((await respond('org-acc3', { contentType: 'deal', contentId: 'd1' })).status).toBe(500);
  });
});
