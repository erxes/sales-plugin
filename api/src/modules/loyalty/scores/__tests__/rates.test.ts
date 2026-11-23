import { describe, expect, it } from 'vite-plus/test';
import { clientAs } from '#/test/client.ts';
import { addRate } from '#/test/fake-rates.ts';
import { campaignIn, dealIn, pointsOf } from './helpers.ts';

// A deal of 20_000 on a wallet of 100 a point: 10% of what it paid with money earns.

describe('points on a deal in other currencies', () => {
  it('earns on its lines in other currencies at its rates, as its total counts them', async () => {
    const org = 'org-srate1';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client);
    const { deal, won, customer } = await dealIn(client, org, campaign);

    // A $1.00 gift box at ₮3,000 is ₮3,000.00 (300_000) beside the teas' 20_000.
    addRate(org, 'USD', 3000);
    await client.dealLines.add({
      dealId: deal.id,
      lines: [{ name: 'Gift box', currency: 'USD', quantity: 1, unitPrice: 100 }],
    });
    await client.deals.move({ id: deal.id, stageId: won });

    expect((await client.deals.get({ id: deal.id })).totalAmount).toBe(320_000);
    expect(await pointsOf(client, customer.id, wallet.id)).toBe(320);
  });
});
