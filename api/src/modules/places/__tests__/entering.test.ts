import { describe, expect, it } from 'vite-plus/test';
import { clientAs, pipelineWith, unitIn } from '#/test/client.ts';
import { addCompany, addCustomer, addProduct } from '#/test/fake-core.ts';

/** A pipeline whose second stage has the product places under test. */
const twoStages = async (owner: ReturnType<typeof clientAs>) => {
  const { stages } = await pipelineWith(owner, ['New', 'Served']);

  return { fresh: stages[0]?.id ?? '', served: stages[1]?.id ?? '' };
};

describe('a deal entering a stage with product places', () => {
  it("places lines by their products' tags, and an excluded tag keeps a product out", async () => {
    const org = 'org-pe1';
    const owner = clientAs(org);
    const beer = await addProduct(org, { name: 'Beer', price: 5_000, tagIds: ['cold'] });
    const tea = await addProduct(org, { name: 'Tea', price: 1_000, tagIds: ['hot'] });

    const icedTea = await addProduct(org, {
      name: 'Iced tea',
      price: 2_000,
      tagIds: ['cold', 'hot'],
    });

    const kitchen = await unitIn(org, { kind: 'branch', name: 'Kitchen' });
    const bar = await unitIn(org, { kind: 'branch', name: 'Bar' });
    const { fresh, served } = await twoStages(owner);

    await owner.places.save({
      stageId: served,
      places: [
        { branchId: kitchen.id, tagIds: ['hot'] },
        { branchId: bar.id, tagIds: ['cold'], excludeTagIds: ['hot'] },
      ],
    });

    const deal = await owner.deals.create({
      stageId: fresh,
      name: 'Table 1',
      lines: [beer, tea, icedTea].map((product) => ({ productId: product.id, quantity: 1 })),
    });

    await owner.deals.move({ id: deal.id, stageId: served });

    const { lines } = await owner.deals.get({ id: deal.id });

    expect(lines.map(({ name, branchId }) => ({ name, branchId }))).toEqual([
      { name: 'Beer', branchId: bar.id },
      { name: 'Tea', branchId: kitchen.id },
      { name: 'Iced tea', branchId: kitchen.id },
    ]);
  });

  it("prices placed lines with their branch's plans, its free units placed there too", async () => {
    const org = 'org-pe2';
    const owner = clientAs(org);
    const tea = await addProduct(org, { name: 'Tea', price: 1_000 });
    const gift = await addProduct(org, { name: 'Gift', price: 500 });
    const bar = await unitIn(org, { kind: 'branch', name: 'Bar' });
    const { fresh, served } = await twoStages(owner);
    const atBar = { productIds: [tea.id], branchIds: [bar.id] };

    await owner.pricing.create({ ...atBar, name: 'Bar tea', type: 'percentage', value: 10 });
    await owner.pricing.create({
      ...atBar,
      name: 'Gift with two',
      type: 'default',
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
    await owner.places.save({ stageId: served, places: [{ branchId: bar.id }] });

    const deal = await owner.deals.create({
      stageId: fresh,
      name: 'Order',
      lines: [{ productId: tea.id, quantity: 2 }],
    });

    // Placed nowhere yet: the deal names no branch, so the bar's plans don't hold.
    expect((await owner.deals.get({ id: deal.id })).lines).toEqual([
      expect.objectContaining({ name: 'Tea', pricingDiscount: 0, amount: 2_000 }),
    ]);

    await owner.deals.move({ id: deal.id, stageId: served });

    const moved = await owner.deals.get({ id: deal.id });

    expect(moved.lines).toEqual([
      expect.objectContaining({
        name: 'Tea',
        branchId: bar.id,
        pricingDiscount: 200,
        amount: 1_800,
      }),
      expect.objectContaining({ name: 'Gift', branchId: bar.id, bonus: true, amount: 0 }),
    ]);
    expect(moved.totalAmount).toBe(1_800);
  });

  it("prints the buying company with its code, each product's code and when the deal came in", async () => {
    const org = 'org-pe3';
    const owner = clientAs(org);
    const tea = await addProduct(org, { name: 'Tea', price: 1_000, code: 'T-01' });
    const acme = addCompany(org, 'Acme LLC', '5012345');
    const bold = addCustomer(org, { firstName: 'Bold', lastName: 'Bat', code: '88112233' });
    const { fresh, served } = await twoStages(owner);

    await owner.places.save({ stageId: served, print: {} });

    const lines = [
      { productId: tea.id, quantity: 2 },
      { name: 'Delivery', quantity: 1, unitPrice: 500 },
    ];

    const forCompany = await owner.deals.create({
      stageId: fresh,
      name: 'Office order',
      companyId: acme.id,
      customerId: bold.id,
      lines,
    });

    const forCustomer = await owner.deals.create({
      stageId: fresh,
      name: 'Home order',
      customerId: bold.id,
      lines,
    });

    await owner.deals.move({ id: forCompany.id, stageId: served });
    await owner.deals.move({ id: forCustomer.id, stageId: served });

    const entered = await owner.deals.get({ id: forCompany.id });

    expect(await owner.places.slips({ dealId: forCompany.id })).toMatchObject([
      {
        dealName: 'Office order',
        enteredAt: entered.stageChangedAt,
        customerName: 'Acme LLC',
        customerCode: '5012345',
        lines: [
          { name: 'Tea', code: 'T-01', unitPrice: 1_000, quantity: 2, amount: 2_000 },
          { name: 'Delivery', code: null, unitPrice: 500 },
        ],
      },
    ]);
    expect(await owner.places.slips({ dealId: forCustomer.id })).toMatchObject([
      { customerName: 'Bold Bat', customerCode: '88112233' },
    ]);
  });
});
