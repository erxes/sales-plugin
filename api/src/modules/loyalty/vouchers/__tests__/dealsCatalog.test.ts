import { describe, expect, it } from 'vite-plus/test';
import { clientAs } from '#/test/client.ts';
import { addCategory, addProduct, catalogReadsDuring } from '#/test/fake-core.ts';
import { dealOf } from './dealHelpers.ts';
import { type Client, customerIn, discountCampaign, issueTo } from './helpers.ts';

const NOTHING_OFF = 'This voucher takes nothing off this deal';

/** `count` vouchers for the customer of a new campaign covering `restrictions`. */
const vouchersOf = async (
  client: Client,
  customerId: string,
  campaign: { title: string; restrictions: { categoryIds?: string[]; productIds?: string[] } },
  count: number,
) => {
  const created = await client.voucherCampaigns.create(discountCampaign(campaign));

  for (let index = 0; index < count; index += 1) {
    await issueTo(client, created.id, [customerId]);
  }
};

describe('the vouchers a deal could pick', () => {
  it('reads core’s catalog once for all of them, however many name categories', async () => {
    const org = 'org-vc1';
    const client = clientAs(org);
    const drinks = await addCategory(org, 'Drinks');
    const food = await addCategory(org, 'Food');
    const tea = await addProduct(org, { name: 'Tea', price: 10_000, categoryId: drinks.id });
    const cake = await addProduct(org, { name: 'Cake', price: 5_000, categoryId: food.id });
    const customer = customerIn(org);

    await vouchersOf(
      client,
      customer.id,
      { title: 'Drinks', restrictions: { categoryIds: [drinks.id] } },
      3,
    );
    await vouchersOf(
      client,
      customer.id,
      { title: 'Food', restrictions: { categoryIds: [food.id] } },
      2,
    );

    // The cake isn't sold while its line is unticked, so a voucher for food takes nothing.
    const { deal } = await dealOf(client, customer.id, [
      { productId: tea.id, quantity: 1 },
      { productId: cake.id, quantity: 1, used: false },
    ]);

    const { result, reads } = await catalogReadsDuring(org, () =>
      client.vouchers.ofDeal({ dealId: deal.id }),
    );

    expect(reads).toEqual({ lookups: 1, categoryLists: 1 });
    expect(
      result.choices
        .map(({ campaignTitle, canPick, reason }) => [campaignTitle, canPick, reason])
        .toSorted((a, b) => String(a[0]).localeCompare(String(b[0]))),
    ).toEqual([
      ['Drinks', true, null],
      ['Drinks', true, null],
      ['Drinks', true, null],
      ['Food', false, NOTHING_OFF],
      ['Food', false, NOTHING_OFF],
    ]);
  });

  it('reads nothing of the catalog when no voucher names a category', async () => {
    const org = 'org-vc2';
    const client = clientAs(org);
    const tea = await addProduct(org, { name: 'Tea', price: 10_000 });
    const cake = await addProduct(org, { name: 'Cake', price: 5_000 });
    const customer = customerIn(org);

    await vouchersOf(
      client,
      customer.id,
      { title: 'Tea', restrictions: { productIds: [tea.id] } },
      2,
    );
    await vouchersOf(
      client,
      customer.id,
      { title: 'Cake', restrictions: { productIds: [cake.id] } },
      1,
    );

    const { deal } = await dealOf(client, customer.id, [{ productId: tea.id, quantity: 1 }]);

    const { result, reads } = await catalogReadsDuring(org, () =>
      client.vouchers.ofDeal({ dealId: deal.id }),
    );

    expect(reads).toEqual({ lookups: 0, categoryLists: 0 });
    expect(result.choices.filter((choice) => choice.canPick)).toHaveLength(2);
  });
});
