import { afterAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { clientAs, eventsOf, listFilter } from '#/test/client.ts';
import { startApp } from '#/test/app.ts';
import { ClientConfig } from '#/modules/pos/client/contract.ts';
import { addCategory, addProduct, setOrganizationDown } from '#/test/fake-core.ts';
import { addEbarimtConfig, editEbarimtConfig } from '#/test/fake-ebarimt.ts';
import { addGateway } from '#/test/fake-payments.ts';

const app = await startApp();

afterAll(app.close);

const Message = z.object({ message: z.string() });

const Saved = z.object({
  orders: z.array(z.object({ clientId: z.string(), id: z.string().optional() }).loose()),
});

const Config = z
  .object({
    productGroups: z.array(z.object({ products: z.array(z.object({ name: z.string() })) })),
  })
  .loose();

const Cover = z.object({ id: z.string() });

const call = app.callPos;

const order = (id: string, fields: Record<string, unknown> = {}) => ({
  id,
  number: `N-${id}`,
  createdAt: '2026-11-10T02:15:00Z',
  type: 'eat',
  lines: [
    { productId: 'p-tea', name: 'Tea', quantity: 2, unitPrice: 300_000 },
    { productId: 'p-cake', name: 'Cake', quantity: 1, unitPrice: 500_000, discount: 100_000 },
  ],
  ...fields,
});

describe('pos client', () => {
  it('pulls its settings, menu with core products, and tables', async () => {
    const drinks = await addCategory('org-c1', 'Drinks');
    const hot = await addCategory('org-c1', 'Hot', drinks.id);
    const cold = await addCategory('org-c1', 'Cold', drinks.id);
    const tea = await addProduct('org-c1', { name: 'Tea', categoryId: hot.id, price: 300_000 });

    await addProduct('org-c1', { name: 'Cola', categoryId: cold.id });
    await addProduct('org-c1', { name: 'Old tea', categoryId: hot.id, status: 'archived' });

    const extra = await addProduct('org-c1', { name: 'Gift wrap' });
    const service = await addProduct('org-c1', { name: 'Service' });
    const client = clientAs('org-c1');
    const created = await client.pos.create({ name: 'Bar', serviceChargeProductId: service.id });

    await client.pos.setProductGroups({
      posId: created.id,
      groups: [
        {
          name: 'Drinks',
          categoryIds: [drinks.id],
          excludedCategoryIds: [cold.id],
          productIds: [extra.id],
        },
      ],
    });
    await client.pos.setSlots({ posId: created.id, slots: [{ code: 'T1' }] });

    const { status, json } = await call(created.token, '/config');
    const body = Config.parse(json);

    expect(status).toBe(200);
    expect(body).toMatchObject({
      pos: { id: created.id, name: 'Bar' },
      currency: 'MNT',
      slots: [{ code: 'T1' }],
      extraProducts: [{ id: service.id }],
    });
    expect(body.productGroups[0]?.products.map((p) => p.name).toSorted()).toEqual([
      'Gift wrap',
      tea.name,
    ]);
    expect((await client.pos.get({ id: created.id })).lastSyncedAt).toBeInstanceOf(Date);
  });

  it("carries the POS's eBarimt config and its payment gateways, in its order", async () => {
    const orgId = 'org-c-pay';
    const client = clientAs(orgId);
    const created = await client.pos.create({ name: 'Till' });
    const qpay = addGateway(orgId, { name: 'QPay main' });
    const card = addGateway(orgId, { name: 'Golomt', key: 'golomt', integrationName: 'Golomt' });
    const off = addGateway(orgId, { name: 'Old', status: 'disabled' });

    addEbarimtConfig(orgId, { name: 'Main shop', posApiUrl: 'http://main.test' });

    const branch = addEbarimtConfig(orgId, {
      name: 'Branch',
      posApiUrl: 'http://branch.test',
      merchantTin: '22222222222',
      posNo: '3',
    });

    const pulled = async () => ClientConfig.parse((await call(created.token, '/config')).json);

    // Nothing picked: every active gateway and the organisation's default config.
    expect(await pulled()).toMatchObject({
      ebarimt: { name: 'Main shop', posApiUrl: 'http://main.test' },
      paymentGateways: [{ id: qpay.id }, { id: card.id }],
    });

    await client.pos.setPayments({
      id: created.id,
      gatewayIds: [card.id, off.id, qpay.id],
      ebarimtId: branch.id,
    });

    const config = await pulled();

    expect(config.pos).toMatchObject({
      paymentGatewayIds: [card.id, off.id, qpay.id],
      ebarimtId: branch.id,
    });
    expect(config.ebarimt).toEqual({
      id: branch.id,
      name: 'Branch',
      posApiUrl: 'http://branch.test',
      companyName: 'Shop LLC',
      merchantTin: '22222222222',
      posNo: '3',
      districtCode: '0101',
      branchNo: '',
      classificationCode: '1234567',
    });
    // A turned-off gateway is left out; what core keeps on its own (settings) never goes.
    expect(config.paymentGateways).toEqual([
      { id: card.id, key: 'golomt', name: 'Golomt', integrationName: 'Golomt', pays: 'bank-qr' },
      { id: qpay.id, key: 'qpay', name: 'QPay main', integrationName: 'QPay', pays: 'bank-qr' },
    ]);

    // A tax core's config switches off is none on the till's receipts, whatever its percent.
    editEbarimtConfig(orgId, branch.id, { hasVat: false, hasCityTax: false, cityTaxPercent: 2 });
    expect((await pulled()).receiptTax?.taxInfo).toMatchObject({
      hasVat: false,
      vatPercent: 0,
      hasCtax: false,
      ctaxPercent: 0,
    });

    // A config turned off in core issues nothing: the hub gets none.
    editEbarimtConfig(orgId, branch.id, { status: 'disabled' });
    expect((await pulled()).ebarimt).toBeNull();
  });

  it('answers a ping while core does, and only its own tills', async () => {
    const { token } = await clientAs('org-c9').pos.create({ name: 'Till' });

    expect(await call(token, '/ping')).toEqual({ status: 200, json: { ok: true } });
    expect((await call('pos_forged', '/ping')).status).toBe(401);

    setOrganizationDown('org-c9', true);

    const down = await call(token, '/ping');

    setOrganizationDown('org-c9', false);
    expect(down.status).toBe(503);
    expect(Message.parse(down.json).message).toContain('erxes core could not be reached');
  });

  it('refuses unknown tokens and bad bodies', async () => {
    expect((await call('pos_forged', '/config')).status).toBe(401);
    expect((await fetch(`${app.url}/pos-client/config`)).status).toBe(401);

    const { token } = await clientAs('org-c2').pos.create({ name: 'Till' });
    const bad = await call(token, '/orders', { orders: [{ id: 'o1' }] });

    expect(bad.status).toBe(400);
    expect(Message.parse(bad.json).message).toContain('number');
  });

  it('saves pushed orders once, totals their lines and publishes created and paid', async () => {
    const client = clientAs('org-c3');

    const { id: posId, token } = await client.pos.create({
      name: 'Cafe',
      paymentTypes: [{ type: 'voucher', title: 'Gift voucher' }],
    });

    const buyer = { buyerType: 'customer', buyerId: 'cust-1' };

    const first = await call(token, '/orders', { orders: [order('a', buyer)] });

    expect(first.status).toBe(200);

    const firstId = Saved.parse(first.json).orders[0]?.id;

    expect(firstId).toBeTypeOf('string');

    expect(Saved.parse(first.json).orders.map((saved) => saved.clientId)).toEqual(['a']);

    const paid = {
      ...buyer,
      status: 'complete',
      paidAt: '2026-11-10T02:30:00Z',
      cashAmount: 700_000,
      paidAmounts: [{ type: 'voucher', amount: 300_000 }],
    };

    const again = await call(token, '/orders', {
      orders: [order('a', paid), order('a', paid), order('b', { paidAt: paid.paidAt })],
    });

    expect(Saved.parse(again.json).orders).toEqual([
      { clientId: 'a', id: firstId ?? '' },
      { clientId: 'a', id: firstId ?? '' },
      { clientId: 'b', error: 'The payments add up to 0, not the total 1000000' },
    ]);

    const { items } = await client.posOrders.list({ posId });

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ totalAmount: 1_000_000, status: 'complete', posName: 'Cafe' });

    const detail = await client.posOrders.get({ id: firstId ?? '' });

    expect(detail.lines.map((line) => [line.name, line.amount])).toEqual([
      ['Tea', 600_000],
      ['Cake', 400_000],
    ]);

    await call(token, '/orders', {
      orders: [
        order('a', {
          ...paid,
          status: 'return',
          returnInfo: { cashAmount: 700_000, returnedAt: '2026-11-10T03:00:00Z' },
        }),
      ],
    });

    const events = await eventsOf('org-c3');

    expect(events.map((event) => [event.type, event.entityType, event.entityId])).toEqual([
      ['sales.pos_order.created', 'sales.pos_order', firstId],
      ['sales.pos_order.paid', 'sales.pos_order', firstId],
      ['sales.pos_order.returned', 'sales.pos_order', firstId],
    ]);
    expect(events[2]?.payload).toMatchObject({ refundAmount: 700_000 });
  });

  it('upserts covers as the hub keeps them, and keeps the office note', async () => {
    const client = clientAs('org-c4');
    const { id: posId, token } = await client.pos.create({ name: 'Till' });
    const settled = { id: 'r1', response: '{"ok":true}', createdAt: '2026-11-10T11:59:00.000Z' };

    const cover = {
      id: 'cover-1',
      endAt: '2026-11-10T12:00:00Z',
      details: [
        {
          paidType: 'cash',
          expected: 300_000,
          counted: 300_000,
          paidSummary: [{ kind: 'cash', kindOfVal: 1000, value: 3, amount: 300_000 }],
        },
        // Cash given back for a card sale takes what the orders say below zero.
        { paidType: 'khaanCard', expected: -50_000, terminalResults: [settled] },
      ],
    };

    const saved = await call(token, '/covers', cover);

    expect(saved.status).toBe(200);

    const coverId = Cover.parse(saved.json).id;

    await client.posCovers.update({ id: coverId, note: 'Counted twice' });
    await call(token, '/covers', { ...cover, status: 'confirm' });

    await call(token, '/covers', { ...cover, status: 'confirm' });
    expect(
      (await eventsOf('org-c4')).map((event) => [event.type, event.summary, event.entityId]),
    ).toEqual([
      ['sales.pos_cover.created', 'Cash-up sent', coverId],
      ['sales.pos_cover.closed', 'Cash-up confirmed', coverId],
    ]);
    await expect(client.posCovers.get({ id: coverId })).resolves.toMatchObject({
      status: 'confirm',
      note: 'Counted twice',
      posName: 'Till',
      details: [
        { paidType: 'cash', expected: 300_000, counted: 300_000, terminalResults: [] },
        {
          paidType: 'khaanCard',
          expected: -50_000,
          counted: 0,
          paidSummary: [],
          terminalResults: [settled],
        },
      ],
    });
    await expect(client.posCovers.list({ posId })).resolves.toMatchObject({
      items: [{ id: coverId }],
      totalCount: 1,
    });

    // The filter bar's conditions: the status, and a note it doesn't have.

    await expect(
      client.posCovers.list({
        posId,
        filter: listFilter([{ path: 'subject.status', op: 'in', value: ['confirm'] }]),
      }),
    ).resolves.toMatchObject({ items: [{ id: coverId }] });
    await expect(
      client.posCovers.list({
        posId,
        filter: listFilter([{ path: 'subject.note', op: 'contains', value: 'once' }]),
      }),
    ).resolves.toMatchObject({ items: [], totalCount: 0 });
    await expect(client.posCovers.remove({ id: coverId })).resolves.toEqual({
      id: coverId,
    });
    await expect(client.posCovers.list({})).resolves.toMatchObject({ items: [] });
  });

  it('sends a deleted cover back to its till, until the hub has opened it again', async () => {
    const client = clientAs('org-c5');
    const { id: posId, token } = await client.pos.create({ name: 'Till' });
    const other = await client.pos.create({ name: 'Other till' });
    const sentBack = async (as = token) => (await call(as, '/covers/reopened')).json;

    const push = async (id: string) =>
      Cover.parse(
        (await call(token, '/covers', { id, status: 'confirm', endAt: '2026-11-10T12:00:00Z' }))
          .json,
      ).id;

    const first = await push('cover-1');
    const second = await push('cover-2');

    expect(await sentBack()).toEqual({ ids: [] });

    await client.posCovers.remove({ id: first });
    await client.posCovers.remove({ id: second });

    expect(await sentBack()).toEqual({ ids: ['cover-1', 'cover-2'] });
    // Another POS's hub isn't told, nor another organisation's.
    expect(await sentBack(other.token)).toEqual({ ids: [] });
    await expect(clientAs('org-c6').posCovers.list({})).resolves.toMatchObject({ items: [] });

    // The hub opened the first again: it is no longer sent back.
    expect((await call(token, '/covers/reopened', { ids: ['cover-1'] })).json).toEqual({
      ok: true,
    });
    expect(await sentBack()).toEqual({ ids: ['cover-2'] });

    // The second comes back corrected: here again, and no longer sent back.
    await push('cover-2');

    expect(await sentBack()).toEqual({ ids: [] });
    await expect(client.posCovers.list({ posId })).resolves.toMatchObject({
      items: [{ clientId: 'cover-2', status: 'confirm' }],
      totalCount: 1,
    });
  });
});
