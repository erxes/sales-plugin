import { describe, expect, it } from 'vite-plus/test';
import { clientAs } from '#/test/client.ts';
import { addCategory, addCompany, addCustomer, addProduct } from '#/test/fake-core.ts';
import { addView } from '#/test/fake-views.ts';

// Prices are in the smallest unit: ₮1 = 100.

type Client = ReturnType<typeof clientAs>;

type PlanFields = Parameters<Client['pricing']['create']>[0];

const line = (productId: string, price: number, quantity = 1, itemId = productId) => ({
  itemId,
  productId,
  price,
  quantity,
});

const setup = async (org: string, price = 1_000_000) => {
  const owner = clientAs(org);
  const product = await addProduct(org, { name: 'Tea', price });

  const plan = (fields: Partial<PlanFields>) =>
    owner.pricing.create({ name: 'Plan', productIds: [product.id], ...fields });

  const price1 = async (fields: Partial<Parameters<Client['pricing']['check']>[0]> = {}) => {
    const [result] = await owner.pricing.check({ items: [line(product.id, price)], ...fields });

    return result;
  };

  return { owner, product, plan, price1 };
};

const buyer = (id: string) => ({ customer: { type: 'customer' as const, id } });

const company = (id: string) => ({ customer: { type: 'company' as const, id } });

describe('pricing rules', () => {
  it('gives each plan type its discount', async () => {
    const { owner, product, plan, price1 } = await setup('org-pr1');
    const gift = await addProduct('org-pr1', { name: 'Gift' });

    const percent = await plan({ type: 'percentage', value: 10 });

    expect(await price1()).toMatchObject({ type: 'percentage', value: 100_000 });

    await owner.pricing.update({
      id: percent.id,
      plan: { name: 'Plan', productIds: [product.id], type: 'subtraction', value: 50_000 },
    });
    expect(await price1()).toMatchObject({ type: 'subtraction', value: 50_000 });

    const fixed = await plan({ type: 'fixed', status: 'draft' });

    await owner.pricingFixedValues.save({
      planId: fixed.id,
      values: [{ productId: product.id, newPrice: 800_000 }],
    });
    await owner.pricing.remove({ id: percent.id });
    await owner.pricing.update({
      id: fixed.id,
      plan: { name: 'Plan', productIds: [product.id], type: 'fixed' },
    });
    expect(await price1()).toMatchObject({ type: 'fixed', value: 200_000 });

    await owner.pricing.remove({ id: fixed.id });
    await plan({ type: 'bonus', bonusProductId: gift.id });
    expect(await price1()).toMatchObject({ value: 0, bonusProductIds: [gift.id] });
  });

  it('rounds the price after the discount to whole units', async () => {
    const cases = [
      ['round', 124_500],
      ['floor', 124_500],
      ['ceil', 114_500],
      ['endsWith9', 124_600],
    ] as const;

    const results = await Promise.all(
      cases.map(async ([priceAdjustType], index) => {
        const { plan, price1 } = await setup(`org-pr2-${index}`, 1_234_500);

        await plan({ type: 'percentage', value: 10, priceAdjustType, priceAdjustFactor: 2 });

        return (await price1())?.value;
      }),
    );

    // ₮12,345 less 10% is ₮11,110.50: endsWith9 sells it at ₮11,099.
    expect(results).toEqual(cases.map(([, value]) => value));
  });

  it('keeps the best plan, and adds up POS base plans', async () => {
    const { plan, price1 } = await setup('org-pr3');

    await plan({ name: 'Ten', type: 'percentage', value: 10 });

    const twenty = await plan({ name: 'Twenty', type: 'percentage', value: 20 });

    await plan({ name: 'Base', type: 'percentage', value: 5, priority: 'posBase' });
    await plan({ name: 'Base 2', type: 'subtraction', value: 1_000, priority: 'posBase' });

    const best = await price1();

    expect(best).toMatchObject({ value: 200_000 });
    expect(best?.reasons).toEqual([expect.objectContaining({ planId: twenty.id, value: 200_000 })]);

    const base = await price1({ prioritizeRule: 'only' });

    expect(base).toMatchObject({ value: 51_000 });
    expect(base?.reasons.map((reason) => reason.planName).toSorted()).toEqual(['Base', 'Base 2']);
  });

  it('discounts whole multiples of every, and fractional quantities as they are', async () => {
    const { owner, product, plan } = await setup('org-pr4', 1_000);
    const gift = await addProduct('org-pr4', { name: 'Gift' });

    const rule = {
      discountType: 'percentage' as const,
      discountValue: 50,
      bonusProductId: null,
      priceAdjustType: 'none' as const,
      priceAdjustFactor: 0,
    };

    const every = await plan({
      type: 'default',
      quantityRules: [{ ...rule, type: 'every', value: 2 }],
    });

    const check = async (quantity: number) =>
      (await owner.pricing.check({ items: [line(product.id, 1_000, quantity)] }))[0];

    // 5 units: 4 at half price is 2,000 off, 400 a unit.
    expect(await check(5)).toMatchObject({ value: 400 });
    expect(await check(2.5)).toMatchObject({ value: 400 });
    expect(await check(1.5)).toMatchObject({ value: 0, reasons: [] });

    await owner.pricing.update({
      id: every.id,
      plan: {
        name: 'Plan',
        type: 'default',
        productIds: [product.id],
        quantityRules: [
          { ...rule, type: 'minimum', value: 3 },
          { ...rule, type: 'exact', value: 2.5, discountType: 'subtraction', discountValue: 100 },
          { ...rule, type: 'every', value: 2, discountType: 'bonus', bonusProductId: gift.id },
        ],
      },
    });

    expect(await check(3)).toMatchObject({ value: 0, bonusProductIds: [gift.id] });
    expect(await check(2.5)).toMatchObject({ value: 0, bonusProductIds: [gift.id] });
    expect(await check(4.5)).toMatchObject({ bonusProductIds: [gift.id, gift.id] });
    expect(await check(1)).toMatchObject({ value: 0, bonusProductIds: [] });
  });

  it('holds price rules on the total and expiry rules on the age', async () => {
    const { plan, price1 } = await setup('org-pr5');

    const rule = {
      discountType: 'subtraction' as const,
      discountValue: 300,
      bonusProductId: null,
      priceAdjustType: 'none' as const,
      priceAdjustFactor: 0,
    };

    await plan({ type: 'default', priceRules: [{ ...rule, type: 'minimum', value: 10_000 }] });

    expect(await price1({ totalAmount: 5_000 })).toMatchObject({ value: 0 });
    expect(await price1({ totalAmount: 10_000 })).toMatchObject({ value: 300 });

    const expiry = await setup('org-pr5b');

    await expiry.plan({
      type: 'default',
      expiryRules: [{ ...rule, type: 'day', value: 3, discountValue: 700 }],
    });

    const aged = (days: number) =>
      expiry.owner.pricing.check({
        items: [
          {
            ...line(expiry.product.id, 1_000_000),
            manufacturedAt: new Date(Date.now() - days * 86_400_000),
          },
        ],
      });

    expect((await aged(2))[0]).toMatchObject({ value: 0 });
    expect((await aged(4))[0]).toMatchObject({ value: 700 });
  });

  it('shares a bundle discount by the times the whole bundle was bought', async () => {
    const org = 'org-pr6';
    const owner = clientAs(org);
    const tea = await addProduct(org, { name: 'Tea', price: 1_000 });
    const cake = await addProduct(org, { name: 'Cake', price: 2_000 });

    await owner.pricing.create({
      name: 'Tea and cake',
      type: 'subtraction',
      value: 100,
      applyType: 'bundle',
      bundles: [[tea.id, cake.id]],
    });

    const both = await owner.pricing.check({
      items: [line(tea.id, 1_000, 2), line(cake.id, 2_000, 1)],
    });

    expect(both.map((each) => each.value)).toEqual([50, 100]);

    const alone = await owner.pricing.check({ items: [line(tea.id, 1_000, 2)] });

    expect(alone[0]).toMatchObject({ value: 0 });
  });

  it('picks products by category, tag and product view, less the excluded', async () => {
    const org = 'org-pr7';
    const owner = clientAs(org);
    const drinks = await addCategory(org, 'Drinks');
    const juice = await addCategory(org, 'Juice', drinks.id);
    const apple = await addProduct(org, { name: 'Apple', price: 1_000, categoryId: juice.id });
    const pear = await addProduct(org, { name: 'Pear', price: 1_000, categoryId: juice.id });
    const bread = await addProduct(org, { name: 'Bread', price: 1_000, tagIds: ['fresh'] });
    const cake = await addProduct(org, { name: 'Cake', price: 1_000, tagIds: ['fresh', 'sweet'] });
    const view = addView(org, 'product', [bread.id]);
    const items = [apple, pear, bread, cake].map((product) => line(product.id, 1_000));
    const values = async () => (await owner.pricing.check({ items })).map((each) => each.value);

    const plan = await owner.pricing.create({
      name: 'Juice',
      type: 'subtraction',
      value: 10,
      applyType: 'category',
      categoryIds: [drinks.id],
      excludeProductIds: [pear.id],
    });

    expect(await values()).toEqual([10, 0, 0, 0]);

    await owner.pricing.update({
      id: plan.id,
      plan: {
        name: 'Fresh',
        type: 'subtraction',
        value: 10,
        applyType: 'tag',
        tagIds: ['fresh'],
        excludeTagIds: ['sweet'],
      },
    });
    expect(await values()).toEqual([0, 0, 10, 0]);

    await owner.pricing.update({
      id: plan.id,
      plan: {
        name: 'View',
        type: 'subtraction',
        value: 10,
        applyType: 'segment',
        segmentIds: [view.id],
      },
    });
    expect(await values()).toEqual([0, 0, 10, 0]);
  });

  it('holds for the buyers it names, by id, tag or view', async () => {
    const org = 'org-pr8';
    const { owner, product, plan, price1 } = await setup(org);
    const regular = addCustomer(org, { tagIds: ['vip'] });
    const banned = addCustomer(org, { tagIds: ['vip', 'banned'] });
    const stranger = addCustomer(org, {});
    const view = addView(org, 'customer', [stranger.id]);

    const vip = await plan({
      type: 'percentage',
      value: 10,
      customerTagIds: ['vip'],
      customerExcludeTagIds: ['banned'],
    });

    expect(await price1(buyer(regular.id))).toMatchObject({ value: 100_000 });
    expect(await price1(buyer(banned.id))).toMatchObject({ value: 0 });
    expect(await price1(buyer(stranger.id))).toMatchObject({ value: 0 });
    expect(await price1()).toMatchObject({ value: 0 });

    await owner.pricing.update({
      id: vip.id,
      plan: {
        name: 'Plan',
        productIds: [product.id],
        type: 'percentage',
        value: 10,
        customerSegmentIds: [view.id],
      },
    });
    expect(await price1(buyer(stranger.id))).toMatchObject({ value: 100_000 });
    expect(await price1(buyer(regular.id))).toMatchObject({ value: 0 });
  });

  it('holds for any kind of buyer it names, and refuses only the kind a tag is excluded from', async () => {
    const org = 'org-pr10';
    const { owner, product, plan, price1 } = await setup(org);
    const vip = addCustomer(org, { tagIds: ['vip'] });
    const partner = addCompany(org, 'Partner', null, 'customer', ['partner']);
    const stranger = addCompany(org, 'Stranger');

    const both = await plan({
      type: 'percentage',
      value: 10,
      customerTagIds: ['vip'],
      companyTagIds: ['partner'],
    });

    expect(await price1(buyer(vip.id))).toMatchObject({ value: 100_000 });
    expect(await price1(company(partner.id))).toMatchObject({ value: 100_000 });
    expect(await price1(company(stranger.id))).toMatchObject({ value: 0 });

    await owner.pricing.update({
      id: both.id,
      plan: {
        name: 'Plan',
        productIds: [product.id],
        type: 'percentage',
        value: 10,
        customerExcludeTagIds: ['vip'],
      },
    });

    expect(await price1(buyer(vip.id))).toMatchObject({ value: 0 });
    expect(await price1(company(stranger.id))).toMatchObject({ value: 100_000 });
    expect(await price1()).toMatchObject({ value: 100_000 });
  });

  it('prices a line sold under a condition by its condition rule alone', async () => {
    const { owner, product, plan } = await setup('org-pr9');

    await plan({
      type: 'percentage',
      value: 10,
      conditionRules: [
        {
          conditionCode: 'damaged',
          discountType: 'subtraction',
          discountValue: 50,
          bonusProductId: null,
          priceAdjustType: 'none',
          priceAdjustFactor: 0,
        },
      ],
    });

    const [plain, damaged] = await owner.pricing.check({
      items: [
        line(product.id, 1_000_000, 1, 'a'),
        { ...line(product.id, 1_000_000, 1, 'b'), conditionCode: 'damaged' },
      ],
    });

    expect(plain).toMatchObject({ value: 100_000 });
    expect(damaged).toMatchObject({ value: 50 });
  });
});
