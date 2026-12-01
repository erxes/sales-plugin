import { describe, expect, it } from 'vite-plus/test';
import { permission } from '#/core.ts';
import { clientAs, pipelineWith, unitIn } from '#/test/client.ts';
import { addCategory, addProduct, addProductField } from '#/test/fake-core.ts';
import { addView } from '#/test/fake-views.ts';

describe('trying product places', () => {
  it('splits and places products as a stage set up this way would, and keeps nothing', async () => {
    const org = 'org-pv1';
    const owner = clientAs(org);
    const pack = addProductField(org, 'pack');
    const drinks = await addCategory(org, 'Drinks');

    const cola = await addProduct(org, {
      name: 'Cola',
      price: 2_000,
      categoryId: drinks.id,
      values: { pack: 12 },
      tagIds: ['cold'],
    });

    const bread = await addProduct(org, { name: 'Bread', price: 3_000 });
    const shop = await unitIn(org, { kind: 'branch', name: 'Shop' });
    const warehouse = await unitIn(org, { kind: 'branch', name: 'Warehouse' });

    const tried = await owner.places.preview({
      packageField: pack,
      split: { categoryIds: [drinks.id] },
      places: [
        { branchId: shop.id },
        { branchId: warehouse.id, tagIds: ['cold'], packages: 'at_least' },
      ],
      lines: [
        { productId: cola.id, quantity: 30 },
        { productId: bread.id, quantity: 2, unitPrice: 2_500 },
      ],
    });

    const placed = { currency: 'MNT', departmentId: null };

    expect(tried).toEqual([
      // The whole packages match both rules and go by the last; the loose units match the first.
      {
        ...placed,
        line: 0,
        productId: cola.id,
        name: 'Cola',
        quantity: 24,
        part: 'whole',
        unitPrice: 2_000,
        rule: 1,
        branchId: warehouse.id,
      },
      {
        ...placed,
        line: 0,
        productId: cola.id,
        name: 'Cola',
        quantity: 6,
        part: 'loose',
        unitPrice: 2_000,
        rule: 0,
        branchId: shop.id,
      },
      {
        ...placed,
        line: 1,
        productId: bread.id,
        name: 'Bread',
        quantity: 2,
        part: null,
        unitPrice: 2_500,
        rule: 0,
        branchId: shop.id,
      },
    ]);
    await expect(owner.places.list()).resolves.toEqual([]);
  });

  it('covers the products a product view holds, and a line no rule matches keeps its place', async () => {
    const org = 'org-pv2';
    const owner = clientAs(org);
    const tea = await addProduct(org, { name: 'Tea', price: 1_000, tagIds: ['hot'] });
    const cake = await addProduct(org, { name: 'Cake', price: 4_000 });
    const bar = await unitIn(org, { kind: 'department', name: 'Bar' });
    const pastry = await unitIn(org, { kind: 'department', name: 'Pastry' });
    const sweets = addView(org, 'product', [cake.id]);

    const tried = await owner.places.preview({
      places: [
        { departmentId: bar.id, excludeTagIds: ['hot'] },
        { departmentId: pastry.id, viewIds: [sweets.id] },
      ],
      lines: [
        { productId: tea.id, quantity: 1 },
        { productId: cake.id, quantity: 1 },
      ],
    });

    expect(tried).toMatchObject([
      { name: 'Tea', rule: null, branchId: null, departmentId: null },
      { name: 'Cake', rule: 1, departmentId: pastry.id },
    ]);
  });

  it('refuses a rule with no place, a range with no room, and a member who can’t read stages', async () => {
    const org = 'org-pv3';
    const owner = clientAs(org);
    const cashier = clientAs(org, [permission('pos.view')]);
    const tea = await addProduct(org, { name: 'Tea', price: 1_000 });
    const bar = await unitIn(org, { kind: 'branch', name: 'Bar' });
    const { stages } = await pipelineWith(owner);
    const stageId = stages[0]?.id ?? '';
    const lines = [{ productId: tea.id, quantity: 1 }];

    await expect(owner.places.preview({ places: [{}], lines })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(
      owner.places.save({
        stageId,
        places: [{ branchId: bar.id, moreThanQuantity: 10, lessThanQuantity: 5 }],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      owner.places.save({
        stageId,
        places: [{ branchId: bar.id, moreThanPrice: 2_000, lessThanPrice: 2_000 }],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      cashier.places.preview({ places: [{ branchId: bar.id }], lines }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
