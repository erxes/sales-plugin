import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { deliverEvent } from '#/modules/erkhet/__tests__/helpers.ts';
import {
  bonusCampaign,
  discountCampaign,
  issueTo,
} from '#/modules/loyalty/vouchers/__tests__/helpers.ts';
import { startApp } from '#/test/app.ts';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { addCompany, addCustomer, addProduct, removeContact } from '#/test/fake-core.ts';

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

const paidOrder = (id: string, buyer: { buyerType: string; buyerId: string }) => ({
  id,
  number: `N-${id}`,
  createdAt: '2026-11-14T02:00:00Z',
  paidAt: '2026-11-14T02:05:00Z',
  status: 'complete',
  cashAmount: 5_000,
  lines: [{ productId: 'p-tea', name: 'Tea', quantity: 1, unitPrice: 5_000 }],
  ...buyer,
});

describe('a customer or company core deleted', () => {
  it('leaves deals and POS orders in place without the link, however often it arrives', async () => {
    const orgId = 'org-gone1';
    const client = clientAs(orgId);
    const { stages } = await pipelineWith(client, ['Open']);
    const stageId = stages[0]?.id ?? '';
    const customer = addCustomer(orgId, { firstName: 'Gone' });
    const company = addCompany(orgId, 'Stays LLC');

    const deal = await client.deals.create({
      stageId,
      name: 'Renewal',
      customerId: customer.id,
      companyId: company.id,
      brokerType: 'customer',
      brokerId: customer.id,
      lines: [{ name: 'Setup', quantity: 1, unitPrice: 20_000 }],
    });

    const { token } = await client.pos.create({ name: 'Till' });

    await app.callPos(token, '/orders', {
      orders: [paidOrder('o1', { buyerType: 'customer', buyerId: customer.id })],
    });

    removeContact(orgId, 'customer', customer.id);

    const deliver = () =>
      deliverEvent(app, orgId, 'core.customer.deleted', { subjectId: customer.id });

    // Core retries until it gets a 2xx, so the same event may come twice.
    expect((await deliver()).status).toBe(204);
    expect((await deliver()).status).toBe(204);

    await expect(client.deals.get({ id: deal.id })).resolves.toMatchObject({
      name: 'Renewal',
      totalAmount: 20_000,
      customerId: null,
      companyId: company.id,
      brokerType: null,
      brokerId: null,
    });
    await expect(client.posOrders.list({})).resolves.toMatchObject({
      items: [{ totalAmount: 5_000, buyerType: null, buyerId: null }],
    });

    // The deal saves again without its deleted customer.
    await expect(client.deals.update({ id: deal.id, name: 'Renewal 2026' })).resolves.toMatchObject(
      { name: 'Renewal 2026', customerId: null },
    );
  });

  it('lets go of the vouchers the deleted customer held on open deals', async () => {
    const orgId = 'org-gone3';
    const client = clientAs(orgId);
    const { stages } = await pipelineWith(client, ['Open', 'Won']);
    const [open = '', won = ''] = stages.map((stage) => stage.id);
    const coffee = await addProduct(orgId, { name: 'Coffee', price: 4_000 });
    const tea = await addProduct(orgId, { name: 'Tea', price: 10_000 });
    const customer = addCustomer(orgId, { firstName: 'Gone' });
    const tenOff = await client.voucherCampaigns.create(discountCampaign());
    const free = await client.voucherCampaigns.create(bonusCampaign({ bonusProductId: coffee.id }));
    const [discount = ''] = (await issueTo(client, tenOff.id, [customer.id])).issued;
    const [bonus = ''] = (await issueTo(client, free.id, [customer.id])).issued;

    const deal = await client.deals.create({
      stageId: open,
      name: 'Breakfast',
      customerId: customer.id,
      lines: [
        { productId: tea.id, quantity: 1 },
        { productId: coffee.id, quantity: 1 },
      ],
    });

    await client.vouchers.setOnDeal({ dealId: deal.id, voucherId: discount });
    expect((await client.deals.get({ id: deal.id })).totalAmount).toBe(9_000);

    removeContact(orgId, 'customer', customer.id);
    await deliverEvent(app, orgId, 'core.customer.deleted', { subjectId: customer.id });

    await expect(client.vouchers.ofDeal({ dealId: deal.id })).resolves.toMatchObject({
      picked: null,
      bonus: [],
    });
    await expect(client.deals.get({ id: deal.id })).resolves.toMatchObject({
      customerId: null,
      totalAmount: 14_000,
    });
    await expect(client.vouchers.get({ id: discount })).resolves.toMatchObject({
      status: 'new',
      history: [
        { action: 'issued' },
        { action: 'held' },
        { action: 'released', createdBy: 'core' },
      ],
    });
    await expect(client.vouchers.get({ id: bonus })).resolves.toMatchObject({ uses: [] });

    // Nothing of theirs is left to refuse the win.
    await expect(client.deals.move({ id: deal.id, stageId: won })).resolves.toMatchObject({
      stageId: won,
    });
  });

  it('drops only the deleted company', async () => {
    const orgId = 'org-gone2';
    const client = clientAs(orgId);
    const { stages } = await pipelineWith(client, ['Open']);
    const customer = addCustomer(orgId, { firstName: 'Stays' });
    const company = addCompany(orgId, 'Gone LLC');

    const deal = await client.deals.create({
      stageId: stages[0]?.id ?? '',
      name: 'Fleet',
      customerId: customer.id,
      companyId: company.id,
    });

    removeContact(orgId, 'company', company.id);
    await deliverEvent(app, orgId, 'core.company.deleted', { subjectId: company.id });

    await expect(client.deals.get({ id: deal.id })).resolves.toMatchObject({
      customerId: customer.id,
      companyId: null,
    });
  });
});
