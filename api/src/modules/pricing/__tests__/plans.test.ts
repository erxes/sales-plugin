import { afterAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { ALL_PERMISSIONS, permission } from '#/core.ts';
import { startApp } from '#/test/app.ts';
import { clientAs, listFilter, pipelineWith } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';

const app = await startApp();

afterAll(app.close);

const Config = z
  .object({
    productGroups: z.array(z.object({ products: z.array(z.object({ price: z.number() })) })),
  })
  .loose();

const Lines = z.object({
  lines: z.array(z.object({ itemId: z.string(), value: z.number() }).loose()),
});

const Plans = z.object({
  plans: z.array(z.object({ planName: z.string(), active: z.boolean() }).loose()),
});

describe('pricing plans', () => {
  it('lists, filters and pages plans, newest change first', async () => {
    const owner = clientAs('org-pp1');
    const tea = await addProduct('org-pp1', { name: 'Tea' });

    await owner.pricing.create({ name: 'Draft tea', status: 'draft', productIds: [tea.id] });
    await owner.pricing.create({ name: 'Summer', type: 'percentage', value: 10 });

    const latest = await owner.pricing.create({ name: 'Winter', type: 'percentage', value: 5 });
    const first = await owner.pricing.list({ limit: 2 });

    expect(first.totalCount).toBe(3);
    expect(first.items.map((plan) => plan.id)[0]).toBe(latest.id);

    const rest = await owner.pricing.list({ limit: 2, cursor: first.nextCursor ?? '' });

    expect(rest.items.map((plan) => plan.name)).toEqual(['Draft tea']);

    const drafts = await owner.pricing.list({
      filter: listFilter([{ path: 'subject.status', op: 'in', value: ['draft'] }]),
    });

    const withTea = await owner.pricing.list({
      filter: listFilter([{ path: 'subject.productId', op: 'in', value: [tea.id] }]),
    });

    const named = await owner.pricing.list({ search: 'summ' });

    expect(drafts.items.map((plan) => plan.name)).toEqual(['Draft tea']);
    expect(withTea.items.map((plan) => plan.name)).toEqual(['Draft tea']);
    expect(named.items.map((plan) => plan.name)).toEqual(['Summer']);
  });

  it('keeps fixed prices per product, and imports them by code', async () => {
    const owner = clientAs('org-pp2');
    const tea = await addProduct('org-pp2', { name: 'Tea', code: 'T1', price: 1_000 });
    const cake = await addProduct('org-pp2', { name: 'Cake', code: 'C1', price: 2_000 });
    const plan = await owner.pricing.create({ name: 'Fixed', productIds: [tea.id, cake.id] });

    await owner.pricingFixedValues.save({
      planId: plan.id,
      values: [{ productId: tea.id, newPrice: 800 }],
    });

    const page = await owner.pricingFixedValues.page({ planId: plan.id });

    expect(
      page.items.map(({ productName, newPrice, status }) => ({ productName, newPrice, status })),
    ).toEqual(
      expect.arrayContaining([
        { productName: 'Tea', newPrice: 800, status: 'saved' },
        { productName: 'Cake', newPrice: 2_000, status: 'new' },
      ]),
    );

    const imported = await owner.pricingFixedValues.import({
      planId: plan.id,
      rows: [
        { code: 'C1', newPrice: 1_500 },
        { code: 'NONE', newPrice: 1 },
      ],
    });

    expect(imported).toEqual({ count: 1, notFound: ['NONE'] });

    const priced = await owner.pricing.check({
      items: [
        { itemId: 'a', productId: tea.id, quantity: 1, price: 1_000 },
        { itemId: 'b', productId: cake.id, quantity: 1, price: 2_000 },
      ],
    });

    expect(priced.map((line) => line.value)).toEqual([200, 500]);

    await owner.pricing.update({ id: plan.id, plan: { name: 'Fixed', productIds: [cake.id] } });

    const after = await owner.pricingFixedValues.page({ planId: plan.id });
    const stale = after.items.find((line) => line.productId === tea.id);

    expect(stale).toMatchObject({ status: 'stale' });
    await owner.pricingFixedValues.remove({ id: stale?.id ?? '' });
    expect((await owner.pricingFixedValues.page({ planId: plan.id })).items).toHaveLength(1);
  });

  it("shows public discounts on products, and keeps each organisation's plans its own", async () => {
    const owner = clientAs('org-pp3');
    const other = clientAs('org-pp3-other');
    const tea = await addProduct('org-pp3', { name: 'Tea', price: 1_000 });

    const plan = await owner.pricing.create({
      name: 'Public',
      type: 'percentage',
      value: 20,
      priority: 'public',
      productIds: [tea.id],
    });

    expect(await owner.pricing.productDiscounts({ productIds: [tea.id] })).toEqual([
      expect.objectContaining({
        planId: plan.id,
        base: false,
        price: 1_000,
        discount: 200,
        discountPercent: 20,
      }),
    ]);

    await expect(other.pricing.get({ id: plan.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await other.pricing.list({})).totalCount).toBe(0);

    const priced = await other.pricing.check({
      items: [{ itemId: 'a', productId: tea.id, quantity: 1, price: 1_000 }],
    });

    expect(priced[0]).toMatchObject({ value: 0 });
  });

  it('refuses members without the pricing permissions', async () => {
    const reader = clientAs('org-pp4', [permission('pricing.view')]);
    const nobody = clientAs('org-pp4', [permission('deal.view')]);

    await expect(reader.pricing.create({ name: 'No' })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(nobody.pricing.list({})).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await reader.pricing.list({})).totalCount).toBe(0);
  });

  it("restates a deal's plan discounts and bonus lines as its lines change", async () => {
    const org = 'org-pp5';
    const owner = clientAs(org);
    const tea = await addProduct(org, { name: 'Tea', price: 1_000 });
    const gift = await addProduct(org, { name: 'Gift', price: 500 });
    const { stages } = await pipelineWith(owner);

    await owner.pricing.create({
      name: 'Ten off',
      type: 'percentage',
      value: 10,
      productIds: [tea.id],
    });
    await owner.pricing.create({
      name: 'Gift with two',
      type: 'default',
      productIds: [tea.id],
      quantityRules: [
        {
          type: 'every',
          value: 2,
          discountType: 'bonus',
          discountValue: 0,
          bonusProductId: gift.id,
          priceAdjustType: 'none',
          priceAdjustFactor: 0,
        },
      ],
    });

    const deal = await owner.deals.create({
      stageId: stages[0]?.id ?? '',
      name: 'Order',
      lines: [{ productId: tea.id, quantity: 2, manualDiscount: 50 }],
    });

    const created = await owner.deals.get({ id: deal.id });
    const [line, bonus] = created.lines;

    expect(line).toMatchObject({
      pricingDiscount: 200,
      discount: 250,
      amount: 1_750,
      bonus: false,
    });
    expect(bonus).toMatchObject({ productId: gift.id, quantity: 1, amount: 0, bonus: true });

    await expect(
      owner.dealLines.remove({ dealId: deal.id, ids: [bonus?.id ?? ''] }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });

    await owner.dealLines.update({
      id: line?.id ?? '',
      line: { productId: tea.id, quantity: 1, manualDiscount: 50 },
    });

    const changed = await owner.deals.get({ id: deal.id });

    expect(changed.lines).toEqual([
      expect.objectContaining({ pricingDiscount: 100, discount: 150 }),
    ]);
  });

  it("sells a deal's products at the pipeline base price where the deal is", async () => {
    const org = 'org-pp7';
    const owner = clientAs(org);
    const tea = await addProduct(org, { name: 'Tea', price: 1_000 });
    const wholesale = await pipelineWith(owner);
    const retail = await pipelineWith(owner);

    await owner.pricing.create({
      name: 'Wholesale',
      type: 'subtraction',
      value: 100,
      priority: 'pipelineBase',
      productIds: [tea.id],
      pipelineId: wholesale.pipeline.id,
    });

    const seller = clientAs(
      org,
      ALL_PERMISSIONS.filter((granted) => granted !== permission('deal.change_prices')),
    );

    const dealIn = async ({ stages }: typeof retail) =>
      owner.deals.create({ stageId: stages[0]?.id ?? '', name: 'Order' });

    const bulk = await dealIn(wholesale);
    const shop = await dealIn(retail);

    const [line] = await seller.dealLines.add({
      dealId: bulk.id,
      lines: [{ productId: tea.id, quantity: 2 }],
    });

    expect(line).toMatchObject({ unitPrice: 900, amount: 1_800 });
    expect((await seller.dealLines.products({ dealId: bulk.id })).items).toEqual([
      expect.objectContaining({ id: tea.id, price: 900, listPrice: 1_000 }),
    ]);

    const [full] = await seller.dealLines.add({
      dealId: shop.id,
      lines: [{ productId: tea.id, quantity: 1 }],
    });

    expect(full).toMatchObject({ unitPrice: 1_000 });
    expect((await seller.dealLines.products({ dealId: shop.id })).items).toEqual([
      expect.objectContaining({ price: 1_000, listPrice: null }),
    ]);
  });

  it('bakes POS base plans into the menu and prices the rest at checkout', async () => {
    const org = 'org-pp6';
    const owner = clientAs(org);
    const tea = await addProduct(org, { name: 'Tea', price: 1_000 });
    const pos = await owner.pos.create({ name: 'Bar' });

    await owner.pos.setProductGroups({
      posId: pos.id,
      groups: [{ name: 'Drinks', productIds: [tea.id] }],
    });
    await owner.pricing.create({
      name: 'Base',
      type: 'subtraction',
      value: 100,
      priority: 'posBase',
      productIds: [tea.id],
    });
    await owner.pricing.create({
      name: 'Evening',
      type: 'subtraction',
      value: 50,
      productIds: [tea.id],
      activeWindows: [{ type: 'daily', startTime: '00:00', endTime: '24:00' }],
    });

    const config = Config.parse((await app.callPos(pos.token, '/config')).json);

    expect(config.productGroups[0]?.products).toEqual([expect.objectContaining({ price: 900 })]);

    const priced = await app.callPos(pos.token, '/pricing', {
      items: [{ itemId: 'a', productId: tea.id, quantity: 1, price: 900 }],
    });

    expect(Lines.parse(priced.json).lines).toEqual([expect.objectContaining({ value: 50 })]);

    const schedule = await app.callPos(pos.token, '/pricing/schedule', { productIds: [tea.id] });

    expect(Plans.parse(schedule.json).plans).toEqual([
      expect.objectContaining({ planName: 'Evening', active: true }),
    ]);
  });
});
