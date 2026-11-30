import { describe, expect, it } from 'vite-plus/test';
import { permission } from '#/core.ts';
import { clientAs, pipelineWith, unitIn } from '#/test/client.ts';
import { addCategory, addProduct, addProductField, renameProductField } from '#/test/fake-core.ts';
import { addRate } from '#/test/fake-rates.ts';

describe('product places', () => {
  it('splits whole packages from loose units and places lines when a deal enters the stage', async () => {
    const org = 'org-pl1';
    const owner = clientAs(org);
    const drinks = await addCategory(org, 'Drinks');
    const juice = await addCategory(org, 'Juice', drinks.id);
    const pack = addProductField(org, 'pack');

    const cola = await addProduct(org, {
      name: 'Cola',
      price: 2_000,
      categoryId: juice.id,
      values: { pack: 12 },
    });

    const bread = await addProduct(org, { name: 'Bread', price: 3_000 });
    const warehouse = await unitIn(org, { kind: 'branch', name: 'Warehouse' });
    const bakery = await unitIn(org, { kind: 'department', name: 'Bakery' });
    const shop = await unitIn(org, { kind: 'branch', name: 'Shop' });
    const { stages } = await pipelineWith(owner, ['New', 'Packed']);
    const [fresh, packed] = stages;

    await owner.places.save({
      stageId: packed?.id ?? '',
      packageField: pack,
      split: { categoryIds: [drinks.id] },
      places: [
        { branchId: shop.id },
        { branchId: warehouse.id, categoryIds: [drinks.id], packages: 'at_least' },
        { departmentId: bakery.id, excludeCategoryIds: [drinks.id] },
      ],
      print: {},
    });

    const deal = await owner.deals.create({
      stageId: fresh?.id ?? '',
      name: 'Order',
      lines: [
        { productId: cola.id, quantity: 30 },
        { productId: bread.id, quantity: 2 },
      ],
    });

    await owner.deals.move({ id: deal.id, stageId: packed?.id ?? '' });

    const moved = await owner.deals.get({ id: deal.id });

    const lines = moved.lines.map(({ name, quantity, amount, branchId, departmentId }) => ({
      name,
      quantity,
      amount,
      branchId,
      departmentId,
    }));

    expect(lines).toEqual([
      { name: 'Cola', quantity: 24, amount: 48_000, branchId: warehouse.id, departmentId: null },
      { name: 'Cola', quantity: 6, amount: 12_000, branchId: shop.id, departmentId: null },
      // The last rule that matches decides both: bakery names no branch.
      { name: 'Bread', quantity: 2, amount: 6_000, branchId: null, departmentId: bakery.id },
    ]);
    expect(moved.totalAmount).toBe(66_000);
    expect(moved.branchIds.toSorted()).toEqual([warehouse.id, shop.id].toSorted());
    expect(moved.departmentIds).toEqual([bakery.id]);

    // With no print groups, a slip for each place the lines went to.
    expect(await owner.places.slips({ dealId: deal.id })).toMatchObject([
      { branchName: 'Warehouse', departmentName: null, lines: [{ quantity: 24 }] },
      { branchName: 'Shop', lines: [{ quantity: 6 }] },
      { branchName: null, departmentName: 'Bakery', lines: [{ name: 'Bread' }] },
    ]);
  });

  it("reads the package size by the field's id, after a rename too, and none once it is gone", async () => {
    const org = 'org-pl5';
    const owner = clientAs(org);
    const pack = addProductField(org, 'pack');
    const cola = await addProduct(org, { name: 'Cola', price: 2_000, values: { pack: 12 } });
    const { stages } = await pipelineWith(owner, ['New', 'Packed']);
    const [fresh, packed] = stages;

    await owner.places.save({
      stageId: packed?.id ?? '',
      packageField: pack,
      split: {},
      print: {},
    });

    const quantitiesAfterMove = async () => {
      const deal = await owner.deals.create({
        stageId: fresh?.id ?? '',
        name: 'Order',
        lines: [{ productId: cola.id, quantity: 30 }],
      });

      await owner.deals.move({ id: deal.id, stageId: packed?.id ?? '' });

      return (await owner.deals.get({ id: deal.id })).lines.map((line) => line.quantity);
    };

    // A member renames the key in core; the stage keeps the id.
    renameProductField(org, pack, 'packSize');
    await expect(quantitiesAfterMove()).resolves.toEqual([24, 6]);

    await owner.places.save({
      stageId: packed?.id ?? '',
      packageField: 'no-such-field',
      split: {},
      print: {},
    });
    await expect(quantitiesAfterMove()).resolves.toEqual([30]);
  });

  it('prints a slip per branch with its lines', async () => {
    const org = 'org-pl2';
    const owner = clientAs(org);
    const tea = await addProduct(org, { name: 'Tea', price: 1_000 });
    const cake = await addProduct(org, { name: 'Cake', price: 5_000 });
    const bar = await unitIn(org, { kind: 'branch', name: 'Bar' });
    const kitchen = await unitIn(org, { kind: 'branch', name: 'Kitchen' });
    const { stages } = await pipelineWith(owner, ['New', 'Cooking']);
    const [fresh, cooking] = stages;

    await owner.places.save({
      stageId: cooking?.id ?? '',
      places: [
        { branchId: bar.id, excludeProductIds: [cake.id] },
        { branchId: kitchen.id, excludeProductIds: [tea.id] },
      ],
      print: {
        headerText: 'Order slip',
        groups: [
          { branchId: kitchen.id, departmentId: null },
          { branchId: bar.id, departmentId: null },
        ],
      },
    });

    const deal = await owner.deals.create({
      stageId: fresh?.id ?? '',
      name: 'Table 4',
      lines: [
        { productId: tea.id, quantity: 2 },
        { productId: cake.id, quantity: 1 },
      ],
    });

    await expect(owner.places.slips({ dealId: deal.id })).resolves.toEqual([]);
    await owner.deals.move({ id: deal.id, stageId: cooking?.id ?? '' });

    expect(await owner.places.slips({ dealId: deal.id })).toMatchObject([
      { branchName: 'Kitchen', headerText: 'Order slip', amount: 5_000, lines: [{ name: 'Cake' }] },
      { branchName: 'Bar', amount: 2_000, lines: [{ name: 'Tea', quantity: 2 }] },
    ]);
  });

  it('prints a line in another currency in its own, and the slip’s total in the deal’s', async () => {
    const org = 'org-pl4';
    const owner = clientAs(org);
    const wine = await addProduct(org, { name: 'Wine', price: 2_000, currency: 'USD' });
    const bread = await addProduct(org, { name: 'Bread', price: 3_000 });
    const bar = await unitIn(org, { kind: 'branch', name: 'Bar' });
    const { stages } = await pipelineWith(owner, ['New', 'Served']);
    const [fresh, served] = stages;

    addRate(org, 'USD', 3000);
    await owner.places.save({
      stageId: served?.id ?? '',
      places: [{ branchId: bar.id }],
      print: { groups: [{ branchId: bar.id, departmentId: null }] },
    });

    const deal = await owner.deals.create({
      stageId: fresh?.id ?? '',
      name: 'Table 5',
      lines: [
        { productId: wine.id, quantity: 1 },
        { productId: bread.id, quantity: 1 },
      ],
    });

    await owner.deals.move({ id: deal.id, stageId: served?.id ?? '' });

    // $20.00 at ₮3,000 is ₮60,000.00, beside ₮30.00 of bread.
    expect(await owner.places.slips({ dealId: deal.id })).toMatchObject([
      {
        branchName: 'Bar',
        currency: 'MNT',
        amount: 6_003_000,
        lines: [
          { name: 'Wine', amount: 2_000, currency: 'USD' },
          { name: 'Bread', amount: 3_000, currency: 'MNT' },
        ],
      },
    ]);
  });

  it('needs pipeline.manage to change places and refuses unknown teams', async () => {
    const org = 'org-pl3';
    const owner = clientAs(org);
    const seller = clientAs(org, [permission('deal.view'), permission('deal.manage')]);
    const { stages } = await pipelineWith(owner);
    const stageId = stages[0]?.id ?? '';

    await expect(seller.places.save({ stageId })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      owner.places.save({ stageId, places: [{ branchId: 'no-such-branch' }] }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    const saved = await owner.places.save({ stageId, print: {} });

    expect(await seller.places.list()).toMatchObject([{ stageId, print: { groups: [] } }]);
    await owner.places.remove({ id: saved.id });
    await expect(owner.places.list()).resolves.toEqual([]);
    await expect(clientAs('org-pl-other').places.list()).resolves.toEqual([]);
  });
});
