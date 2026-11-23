import { afterAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { addCategory, addProduct } from '#/test/fake-core.ts';
import { addRate, refuseRates } from '#/test/fake-rates.ts';

const app = await startApp();

afterAll(app.close);

const Menu = z
  .object({
    currency: z.string(),
    productGroups: z.array(
      z.object({
        products: z.array(z.object({ name: z.string(), price: z.number(), currency: z.string() })),
      }),
    ),
  })
  .loose();

describe('a POS menu in other currencies', () => {
  it('sells a product priced in another currency at the day’s rate, and leaves out one with none', async () => {
    const org = 'org-menu1';
    const drinks = await addCategory(org, 'Drinks');

    await addProduct(org, { name: 'Tea', categoryId: drinks.id, price: 300_000 });
    await addProduct(org, { name: 'Wine', categoryId: drinks.id, price: 2_550, currency: 'USD' });
    await addProduct(org, { name: 'Beer', categoryId: drinks.id, price: 400, currency: 'EUR' });
    addRate(org, 'USD', 3450.5);

    const client = clientAs(org);
    const created = await client.pos.create({ name: 'Bar' });

    await client.pos.setProductGroups({
      posId: created.id,
      groups: [{ name: 'Drinks', categoryIds: [drinks.id] }],
    });

    const { status, json } = await app.callPos(created.token, '/config');
    const menu = Menu.parse(json);

    expect(status).toBe(200);
    expect(menu.currency).toBe('MNT');
    // $25.50 at ₮3,450.50 is ₮87,987.75; no EUR rate, so no beer.
    expect(
      menu.productGroups[0]?.products.toSorted((a, b) => a.name.localeCompare(b.name)),
    ).toEqual([
      expect.objectContaining({ name: 'Tea', price: 300_000, currency: 'MNT' }),
      expect.objectContaining({ name: 'Wine', price: 8_798_775, currency: 'MNT' }),
    ]);
  });

  it('leaves out a product in another currency while core refuses the rates, and still syncs', async () => {
    const org = 'org-menu2';
    const drinks = await addCategory(org, 'Drinks');

    await addProduct(org, { name: 'Tea', categoryId: drinks.id, price: 300_000 });
    await addProduct(org, { name: 'Wine', categoryId: drinks.id, price: 2_550, currency: 'USD' });
    addRate(org, 'USD', 3450.5);
    refuseRates(org);

    const client = clientAs(org);
    const created = await client.pos.create({ name: 'Bar' });

    await client.pos.setProductGroups({
      posId: created.id,
      groups: [{ name: 'Drinks', categoryIds: [drinks.id] }],
    });

    const { status, json } = await app.callPos(created.token, '/config');

    expect(status).toBe(200);
    expect(Menu.parse(json).productGroups[0]?.products.map((product) => product.name)).toEqual([
      'Tea',
    ]);
  });
});
