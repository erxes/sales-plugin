import { describe, expect, it } from 'vite-plus/test';
import { clientAs, pipelineWith, unitIn } from '#/test/client.ts';
import { addCustomer, addProduct } from '#/test/fake-core.ts';

// Trying a plan as it is being edited: priced as if saved and active, and nothing is kept.

const one = (productId: string, quantity = 1) => [{ productId, quantity }];

describe('trying a pricing plan', () => {
  it('prices a sale with a new plan, and keeps nothing', async () => {
    const org = 'org-pv1';
    const owner = clientAs(org);
    const tea = await addProduct(org, { name: 'Tea', price: 1_000 });
    const cake = await addProduct(org, { name: 'Cake', price: 2_000 });

    const tried = await owner.pricing.preview({
      plan: {
        name: 'Tea week',
        status: 'draft',
        type: 'percentage',
        value: 10,
        productIds: [tea.id],
      },
      items: [
        { productId: tea.id, quantity: 2 },
        { productId: cake.id, quantity: 1 },
      ],
    });

    expect(tried).toMatchObject({ active: false, blocks: [] });
    expect(tried.lines).toEqual([
      expect.objectContaining({ name: 'Tea', inPlan: true, price: 1_000, planDiscount: 100 }),
      expect.objectContaining({ name: 'Cake', inPlan: false, planDiscount: 0, discount: 0 }),
    ]);
    expect(tried.lines[0]?.reasons).toEqual([
      expect.objectContaining({ planName: 'Tea week', value: 100 }),
    ]);
    expect((await owner.pricing.list({})).totalCount).toBe(0);
  });

  it('stands in for the saved plan, beside the other plans that price the sale', async () => {
    const org = 'org-pv2';
    const owner = clientAs(org);
    const tea = await addProduct(org, { name: 'Tea', price: 1_000 });
    const fields = { name: 'Ten', type: 'percentage' as const, productIds: [tea.id] };
    const saved = await owner.pricing.create({ ...fields, value: 10 });

    await owner.pricing.create({ ...fields, name: 'Big', value: 30 });

    const tried = await owner.pricing.preview({
      planId: saved.id,
      plan: { ...fields, value: 20 },
      items: one(tea.id),
    });

    expect(tried.lines).toEqual([expect.objectContaining({ planDiscount: 200, discount: 300 })]);
    expect(tried.lines[0]?.reasons.map((reason) => reason.planName)).toEqual(['Big']);
    expect(await owner.pricing.get({ id: saved.id })).toMatchObject({ value: 10 });
  });

  it('says what keeps the plan from pricing the sale', async () => {
    const org = 'org-pv3';
    const owner = clientAs(org);
    const tea = await addProduct(org, { name: 'Tea', price: 1_000 });
    const shop = await unitIn(org, { kind: 'branch', name: 'Shop' });
    const depot = await unitIn(org, { kind: 'branch', name: 'Depot' });
    const till = await owner.pos.create({ name: 'Depot till', branchId: depot.id });
    const vip = addCustomer(org, { tagIds: ['vip'] });

    const plan = {
      name: 'Shop VIPs',
      type: 'subtraction' as const,
      value: 100,
      productIds: [tea.id],
      branchIds: [shop.id],
      customerTagIds: ['vip'],
      startDate: new Date(Date.now() + 86_400_000),
    };

    const tried = await owner.pricing.preview({
      plan,
      where: { kind: 'pos', posId: till.id },
      items: one(tea.id),
    });

    expect(tried.blocks).toEqual(['dates', 'place', 'buyer']);
    expect(tried.lines).toEqual([expect.objectContaining({ planDiscount: 0 })]);

    const fits = await owner.pricing.preview({
      plan: { ...plan, branchIds: [depot.id], startDate: null },
      where: { kind: 'pos', posId: till.id },
      customer: { type: 'customer', id: vip.id },
      items: one(tea.id),
    });

    expect(fits.blocks).toEqual([]);
    expect(fits.lines).toEqual([expect.objectContaining({ planDiscount: 100 })]);
  });

  it('starts from the base prices where the sale is', async () => {
    const org = 'org-pv4';
    const owner = clientAs(org);
    const tea = await addProduct(org, { name: 'Tea', price: 1_000 });
    const { pipeline } = await pipelineWith(owner);
    const till = await owner.pos.create({ name: 'Bar' });
    const off = { type: 'subtraction' as const, productIds: [tea.id] };

    await owner.pricing.create({ ...off, name: 'Menu', value: 100, priority: 'posBase' });
    await owner.pricing.create({
      ...off,
      name: 'Wholesale',
      value: 200,
      priority: 'pipelineBase',
      pipelineId: pipeline.id,
    });

    const tenth = { name: 'Tenth', type: 'percentage' as const, value: 10, productIds: [tea.id] };

    const atPos = await owner.pricing.preview({
      plan: tenth,
      where: { kind: 'pos', posId: till.id },
      items: one(tea.id),
    });

    const inDeal = await owner.pricing.preview({
      plan: tenth,
      where: { kind: 'deal', pipelineId: pipeline.id },
      items: one(tea.id),
    });

    expect(atPos.lines).toEqual([
      expect.objectContaining({
        listPrice: 1_000,
        price: 900,
        basePlans: ['Menu'],
        planDiscount: 90,
      }),
    ]);
    expect(inDeal.lines).toEqual([
      expect.objectContaining({ price: 800, basePlans: ['Wholesale'], planDiscount: 80 }),
    ]);

    const baseInDeal = await owner.pricing.preview({
      plan: { ...off, name: 'Menu too', value: 50, priority: 'posBase' },
      where: { kind: 'deal', pipelineId: pipeline.id },
      items: one(tea.id),
    });

    expect(baseInDeal.blocks).toEqual(['priority']);
  });

  it('names the POS a plan prices at, and the plans each POS has', async () => {
    const org = 'org-pv5';
    const owner = clientAs(org);
    const shop = await unitIn(org, { kind: 'branch', name: 'Shop' });
    const depot = await unitIn(org, { kind: 'branch', name: 'Depot' });
    const { pipeline } = await pipelineWith(owner);
    const bar = await owner.pos.create({ name: 'Bar', branchId: shop.id });

    await owner.pos.create({ name: 'Annex', branchId: depot.id });
    await owner.pos.create({ name: 'Cart' });

    const names = async (plan: Parameters<typeof owner.pricing.reach>[0]) =>
      (await owner.pricing.reach(plan)).pos?.map((each) => each.name);

    expect(await names({})).toEqual(['Annex', 'Bar', 'Cart']);
    expect(await names({ branchIds: [shop.id] })).toEqual(['Bar']);
    expect(await names({ pipelineId: pipeline.id })).toEqual([]);
    expect(await names({ priority: 'pipelineBase' })).toEqual([]);

    await owner.pricing.create({ name: 'Everywhere', type: 'percentage', value: 5 });
    await owner.pricing.create({ name: 'Shop only', branchIds: [shop.id] });
    await owner.pricing.create({ name: 'Depot only', branchIds: [depot.id] });
    await owner.pricing.create({ name: 'Deals', pipelineId: pipeline.id });

    const plans = await owner.pricing.atPos({ posId: bar.id });

    expect(plans.map((plan) => plan.name)).toEqual(['Everywhere', 'Shop only']);
  });
});
