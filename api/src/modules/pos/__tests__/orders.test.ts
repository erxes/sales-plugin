import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { permission } from '#/core.ts';
import { auditOf, eventsOf, clientAs, listFilter } from '#/test/client.ts';
import { addCategory, addProduct } from '#/test/fake-core.ts';
import { addProgram } from '#/test/fake-loyalty.ts';
import { saveOrders } from '../client/sync.ts';

const ORG = 'org-o1';
const client = clientAs(ORG);
let posId = '';
let tea = '';
let cake = '';
let hotId = '';

const line = (productId: string, quantity: number, unitPrice: number) => ({
  productId,
  name: productId === tea ? 'Tea' : 'Cake',
  quantity,
  unitPrice,
  discountPercent: 0,
  discount: 0,
  isPackage: false,
  isTake: false,
});

const order = (id: string, fields: Partial<Parameters<typeof saveOrders>[1][number]>) => ({
  id,
  number: id,
  status: 'complete' as const,
  type: 'eat' as const,
  isPre: false,
  createdAt: new Date('2026-11-10T02:00:00Z'),
  cashAmount: 0,
  mobileAmount: 0,
  paidAmounts: [],
  lines: [],
  receipts: [],
  ...fields,
});

beforeAll(async () => {
  const hot = await addCategory(ORG, 'Hot');

  hotId = hot.id;

  tea = (await addProduct(ORG, { name: 'Tea', code: 'T-1', categoryId: hot.id })).id;
  cake = (await addProduct(ORG, { name: 'Cake', code: 'C-1' })).id;

  const created = await client.pos.create({
    name: 'Cafe',
    paymentTypes: [{ type: 'voucher', title: 'Gift voucher' }],
  });

  posId = created.id;

  const results = await saveOrders({ orgId: ORG, posId }, [
    order('1', {
      paidAt: new Date('2026-11-10T02:10:00Z'),
      cashAmount: 600_000,
      lines: [line(tea, 2, 300_000)],
      buyerType: 'customer',
      buyerId: 'ann',
      userId: 'cashier-1',
    }),
    order('2', {
      paidAt: new Date('2026-11-10T03:20:00Z'),
      mobileAmount: 200_000,
      paidAmounts: [{ type: 'voucher', amount: 500_000 }],
      lines: [line(tea, 1, 300_000), line(cake, 1, 400_000)],
      buyerType: 'customer',
      buyerId: 'ann',
    }),
    order('3', { status: 'new', type: 'take', lines: [line(cake, 1, 400_000)] }),
  ]);

  if (!results.every((result) => 'id' in result)) throw new Error('an order was refused');
});

const numbers = (page: { items: { number: string }[] }) =>
  page.items.map((one) => one.number).toSorted();

describe('pos orders', () => {
  it('filters and pages the order list', async () => {
    const page = await client.posOrders.list({ posId, limit: 2 });

    expect(page.items).toHaveLength(2);

    const rest = await client.posOrders.list({ posId, limit: 2, cursor: page.nextCursor ?? '' });

    expect(rest).toMatchObject({ items: [{}], nextCursor: null });
    await expect(client.posOrders.list({ paid: false })).resolves.toMatchObject({
      items: [{ number: '3' }],
    });
    await expect(client.posOrders.list({ types: ['take'] })).resolves.toMatchObject({
      items: [{ number: '3' }],
    });
    await expect(client.posOrders.list({ userId: 'cashier-1' })).resolves.toMatchObject({
      items: [{ number: '1' }],
    });
    await expect(client.posOrders.list({ search: '2' })).resolves.toMatchObject({
      items: [{ number: '2' }],
    });

    // The filter bar's day range: Nov 10 to Nov 10 from local midnight to the day's end, in UTC+8.
    const day = {
      createdFrom: new Date('2026-11-09T16:00:00.000Z'),
      createdTo: new Date('2026-11-10T15:59:59.999Z'),
    };

    expect((await client.posOrders.list({ posId, ...day })).items).toHaveLength(3);
    await expect(
      client.posOrders.list({ posId, createdFrom: new Date('2026-11-10T16:00:00.000Z') }),
    ).resolves.toMatchObject({ items: [] });
    // A customer's orders, as their panel in core lists them.
    const ann = await client.posOrders.list({ customerIds: ['ann'], companyIds: ['acme'] });

    expect(ann.items.map((one) => one.number).toSorted()).toEqual(['1', '2']);
    await expect(client.posOrders.list({ companyIds: ['ann'] })).resolves.toMatchObject({
      items: [],
    });
  });

  it("narrows by the filter bar's conditions, with `me` the member asking", async () => {
    expect(
      numbers(
        await client.posOrders.list({
          posId,
          filter: listFilter([{ path: 'subject.paidAt', op: 'not_exists' }]),
        }),
      ),
    ).toEqual(['3']);
    expect(
      numbers(
        await client.posOrders.list({
          filter: listFilter([
            { path: 'subject.status', op: 'in', value: ['new'] },
            { path: 'subject.totalAmount', op: 'gte', value: 100_000 },
          ]),
        }),
      ),
    ).toEqual(['3']);
    await expect(
      clientAs(ORG, undefined, 'cashier-1').posOrders.list({
        filter: listFilter([{ path: 'subject.userId', op: 'eq', value: 'me' }]),
      }),
    ).resolves.toMatchObject({ items: [{ number: '1' }] });
    await expect(
      client.posOrders.summary({
        filter: listFilter([{ path: 'subject.paidAt', op: 'exists' }]),
      }),
    ).resolves.toMatchObject({ count: 2, totalAmount: 1_300_000 });
    await expect(
      client.posOrders.list({
        filter: listFilter([{ path: 'subject.buyerId', op: 'eq', value: 'x' }]),
      }),
    ).rejects.toMatchObject({ code: 'INVALID_FILTER' });
  });

  it('sums amounts and payment types, overall and per hour', async () => {
    await expect(client.posOrders.summary({ paid: true })).resolves.toEqual({
      count: 2,
      totalAmount: 1_300_000,
      cashAmount: 600_000,
      mobileAmount: 200_000,
      paidAmounts: [{ type: 'voucher', title: 'Gift voucher', amount: 500_000 }],
    });

    const hourly = await client.posOrders.summaryByPeriod({ period: 'hour' });

    expect(hourly.types).toEqual({ voucher: 'Gift voucher' });
    expect(hourly.periods).toEqual([
      expect.objectContaining({ period: '2026-11-10 02', count: 1, paidAmounts: {} }),
      expect.objectContaining({ period: '2026-11-10 03', paidAmounts: { voucher: 500_000 } }),
    ]);
  });

  it('groups orders by buyer and lists every line', async () => {
    await expect(client.posOrders.byBuyer({})).resolves.toEqual({
      items: [expect.objectContaining({ buyerId: 'ann', orders: 2, totalAmount: 1_300_000 })],
      totalCount: 1,
    });

    const lines = await client.posOrders.lines({ posId });

    expect(lines.totalCount).toBe(4);
    expect(lines.items[0]).toMatchObject({ posName: 'Cafe' });
  });

  it('reports product sales with core codes, by category and search', async () => {
    const all = await client.posOrders.products({ posId });

    expect(all.items).toEqual([
      expect.objectContaining({
        productId: tea,
        quantity: 3,
        amount: 900_000,
        byHour: { 2: 2, 3: 1 },
      }),
      expect.objectContaining({ productId: cake, code: 'C-1', quantity: 2, amount: 800_000 }),
    ]);

    const searched = (await client.posOrders.products({ productSearch: 't-1' })).items;
    const inCategory = (await client.posOrders.products({ categoryId: hotId })).items;

    expect(searched.map((item) => item.name)).toEqual(['Tea']);
    expect(inCategory.map((item) => item.name)).toEqual(['Tea']);
  });

  it("shows the reports only within the POS, the organisation and the member's permission", async () => {
    const other = await client.pos.create({ name: 'Bar' });
    const inPos = { posId: other.id };

    await expect(client.posOrders.products(inPos)).resolves.toEqual({ items: [], totalCount: 0 });
    await expect(client.posOrders.lines(inPos)).resolves.toEqual({ items: [], totalCount: 0 });
    await expect(client.posOrders.byBuyer(inPos)).resolves.toEqual({ items: [], totalCount: 0 });
    await expect(client.posOrders.summaryByPeriod({ ...inPos, period: 'day' })).resolves.toEqual({
      types: {},
      periods: [],
    });

    const daily = await client.posOrders.summaryByPeriod({ posId, period: 'day' });

    expect(daily.periods).toEqual([
      expect.objectContaining({ period: '2026-11-10', count: 2, totalAmount: 1_300_000 }),
    ]);
    const [sold] = (await client.posOrders.lines({ posId, limit: 1 })).items;

    await expect(client.posOrders.get({ id: sold?.orderId ?? '' })).resolves.toMatchObject({
      currency: sold?.currency,
    });

    const stranger = clientAs('org-o2');

    await expect(stranger.posOrders.lines({})).resolves.toEqual({ items: [], totalCount: 0 });
    await expect(stranger.posOrders.byBuyer({})).resolves.toEqual({ items: [], totalCount: 0 });

    const noOrders = clientAs(ORG, [permission('pos.view')]);
    const forbidden = { code: 'FORBIDDEN' };

    await expect(noOrders.posOrders.products({ posId })).rejects.toMatchObject(forbidden);
    await expect(noOrders.posOrders.lines({ posId })).rejects.toMatchObject(forbidden);
    await expect(noOrders.posOrders.byBuyer({ posId })).rejects.toMatchObject(forbidden);
    await expect(
      noOrders.posOrders.summaryByPeriod({ posId, period: 'hour' }),
    ).rejects.toMatchObject(forbidden);
  });

  it('changes payments only when they balance, and audits it', async () => {
    const { items } = await client.posOrders.list({ search: '1', paid: true });
    const id = items[0]?.id ?? '';

    await expect(client.posOrders.changePayments({ id, cashAmount: 100 })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(
      client.posOrders.changePayments({ id, cashAmount: 100_000, mobileAmount: 500_000 }),
    ).resolves.toMatchObject({ cashAmount: 100_000, mobileAmount: 500_000 });

    await expect(auditOf(ORG)).resolves.toContain('sales.pos_order.payments_changed');
    expect((await eventsOf(ORG)).at(-1)).toMatchObject({
      type: 'sales.pos_order.payments_changed',
      entityType: 'sales.pos_order',
      entityId: id,
      payload: { orderId: id, cashAmount: 100_000, mobileAmount: 500_000 },
    });
  });

  it('takes more points only from an order a customer or company bought', async () => {
    const orgId = 'org-o2';
    const owner = clientAs(orgId);
    const program = await addProgram(orgId);
    const cookie = (await addProduct(orgId, { name: 'Cookie', code: 'K-1' })).id;

    const till = await owner.pos.create({
      name: 'Kiosk',
      paymentTypes: [{ programId: program.id }],
    });

    const points = till.paymentTypes.find((type) => type.programId)?.type ?? '';
    const sale = { paidAt: new Date('2026-11-10T02:10:00Z'), lines: [line(cookie, 1, 300_000)] };

    // A walk-in's sale and a team member's, each paid in cash; and a walk-in's the till took
    // points for.
    const saved = await saveOrders({ orgId, posId: till.id }, [
      order('k1', { ...sale, cashAmount: 300_000 }),
      order('k2', { ...sale, cashAmount: 300_000, buyerType: 'user', buyerId: 'cashier-1' }),
      order('k3', {
        ...sale,
        cashAmount: 200_000,
        paidAmounts: [{ type: points, amount: 100_000 }],
      }),
    ]);

    const [walkIn = '', staff = '', tookPoints = ''] = saved.map((result) =>
      'id' in result && result.id ? result.id : '',
    );

    for (const id of [walkIn, staff]) {
      await expect(
        owner.posOrders.changePayments({
          id,
          cashAmount: 200_000,
          paidAmounts: [{ type: points, amount: 100_000 }],
        }),
      ).rejects.toThrow('Attach a customer or company to pay with points');

      expect(await owner.posOrders.get({ id })).toMatchObject({
        cashAmount: 300_000,
        paidAmounts: [],
      });
    }

    // Points it was paid with stand as they were, with no customer or company: the rest changes.
    await expect(
      owner.posOrders.changePayments({
        id: tookPoints,
        mobileAmount: 200_000,
        paidAmounts: [{ type: points, amount: 100_000 }],
      }),
    ).resolves.toMatchObject({ cashAmount: 0, mobileAmount: 200_000 });
  });

  it('keeps a POS that has orders', async () => {
    await expect(client.pos.remove({ id: posId })).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});
