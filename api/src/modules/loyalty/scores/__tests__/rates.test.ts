import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { addRate } from '#/test/fake-rates.ts';
import { deliverQueued } from '#/test/jobs.ts';
import { pointsOf } from '../../__tests__/helpers.ts';
import { campaignIn, dealIn } from './helpers.ts';

// A deal of 20_000 on a programme of 100 a point: 10% of what it paid with money earns.

vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();
  const contract = await import('@erxes/core-contract');

  return {
    ...sdk,
    verifyCoreJob: async (authorization: string | undefined, body: string) => {
      if (authorization !== 'Bearer core') throw new Error('invalid signature');

      return contract.PluginJobDelivery.parse(JSON.parse(body));
    },
  };
});

const app = await startApp();

afterAll(app.close);

describe('points on a deal in other currencies', () => {
  it('earns on its lines in other currencies at its rates, as its total counts them', async () => {
    const org = 'org-srate1';
    const client = clientAs(org);
    const { program, campaign } = await campaignIn(client, org);
    const { deal, won, customer } = await dealIn(client, org, campaign);

    // A $1.00 gift box at ₮3,000 is ₮3,000.00 (300_000) beside the teas' 20_000.
    addRate(org, 'USD', 3000);
    await client.dealLines.add({
      dealId: deal.id,
      lines: [{ name: 'Gift box', currency: 'USD', quantity: 1, unitPrice: 100 }],
    });
    await client.deals.move({ id: deal.id, stageId: won });
    await deliverQueued(app, org, 'loyalty.points');

    expect((await client.deals.get({ id: deal.id })).totalAmount).toBe(320_000);
    expect(pointsOf(org, customer, program.id)).toBe(320);
  });
});
