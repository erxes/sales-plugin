import { afterAll, describe, expect, it } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { addCategory, catalogReadsDuring } from '#/test/fake-core.ts';
import { customerIn, discountCampaign, issueTo } from './helpers.ts';
import { lineOf, tillOf } from './till.ts';

// What the till's list of the buyer's vouchers reads of core: the catalog once, for all of them.

const app = await startApp();

afterAll(app.close);

describe('the buyer’s vouchers at the till', () => {
  it('reads core’s catalog once for all of them, however many name categories', async () => {
    const org = 'org-vpcat1';
    const till = await tillOf(app, org);
    const { client, hot, tea, coffee } = till;
    const cold = await addCategory(org, 'Cold drinks');
    const customer = customerIn(org);

    const [hotOnes, coldOnes] = await Promise.all([
      client.voucherCampaigns.create(
        discountCampaign({ title: 'Hot', restrictions: { categoryIds: [hot.id] } }),
      ),
      client.voucherCampaigns.create(
        discountCampaign({ title: 'Cold', restrictions: { categoryIds: [cold.id] } }),
      ),
    ]);

    for (const campaignId of [hotOnes.id, hotOnes.id, hotOnes.id, coldOnes.id, coldOnes.id]) {
      await issueTo(client, campaignId, [customer.id]);
    }

    const { result, reads } = await catalogReadsDuring(org, () =>
      till.vouchers({
        buyerType: 'customer',
        buyerId: customer.id,
        lines: [lineOf(tea, 1), lineOf(coffee, 1)],
      }),
    );

    expect(reads).toEqual({ lookups: 1, categoryLists: 1 });
    expect(
      result.discounts
        .map(({ campaignTitle, pickable, reason }) => [campaignTitle, pickable, reason])
        .toSorted((a, b) => String(a[0]).localeCompare(String(b[0]))),
    ).toEqual([
      ['Cold', false, 'This voucher takes nothing off this order'],
      ['Cold', false, 'This voucher takes nothing off this order'],
      ['Hot', true, null],
      ['Hot', true, null],
      ['Hot', true, null],
    ]);
  });
});
