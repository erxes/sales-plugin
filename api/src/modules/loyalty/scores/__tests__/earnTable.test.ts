import { describe, expect, it } from 'vite-plus/test';
import { clientAs } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { addWallet, tiersOf } from '#/test/fake-loyalty-reads.ts';
import { customerIn } from '../../__tests__/helpers.ts';
import { type Client, earnRow, tableOf } from './helpers.ts';

// A wallet of ₮1 (100 in the smallest unit) a point: 10_000 is 100 points of money.

const previewOf = async (
  client: Client,
  walletId: string,
  rows: ReturnType<typeof earnRow>[],
  amount = 10_000,
  rounding: 'floor' | 'round' | 'none' = 'none',
) => client.scoreCampaigns.tablePreview({ walletId, amount, table: tableOf(rows, { rounding }) });

describe('score campaign earning table', () => {
  it('turns each value type into points at the wallet rate', async () => {
    const client = clientAs('org-se1');
    const wallet = addWallet('org-se1');

    const cases = [
      [earnRow('base', 'percent', { all: 5 })],
      [earnRow('base', 'multiplier', { all: 1 })],
      [earnRow('base', 'percent', { all: 5 }), earnRow('bonus', 'fixed', { all: 7 })],
      [earnRow('base', 'percent', { all: 5 }), earnRow('bonus', 'multiplier', { all: 3 })],
      [earnRow('base', 'percent', { all: 5 }), earnRow('bonus', 'percent', { all: 2 })],
    ];

    const totals = await Promise.all(
      cases.map(async (rows) => (await previewOf(client, wallet.id, rows))[0]?.total),
    );

    // 5% of 10_000 is 500, 5 points; ×1 is 100 points; a fixed bonus adds its points; a ×3
    // bonus adds the base twice more; a 2% bonus adds 2 points.
    expect(totals).toEqual([5, 100, 12, 15, 7]);
  });

  it('earns the first matching base row only, and every matching bonus row on top', async () => {
    const client = clientAs('org-se2');
    const wallet = addWallet('org-se2');

    const [preview] = await previewOf(client, wallet.id, [
      earnRow('base', 'percent', { all: 1 }, { conditions: { minAmount: 50_000 } }),
      earnRow('base', 'percent', { all: 3 }, { name: 'Everyone' }),
      earnRow('base', 'percent', { all: 9 }, { name: 'Never reached' }),
      earnRow('bonus', 'fixed', { all: 1 }, { name: 'Thanks' }),
      earnRow('bonus', 'fixed', { all: 2 }, { name: 'Big', conditions: { minAmount: 20_000 } }),
    ]);

    expect(preview?.total).toBe(4);
    expect(preview?.breakdown.map((item) => [item.name, item.points])).toEqual([
      ['Everyone', 3],
      ['Thanks', 1],
    ]);
  });

  it('reads the tier column of the owner, and none where the tier has no value', async () => {
    const client = clientAs('org-se3');
    const wallet = addWallet('org-se3', { tiers: tiersOf('Silver', 'Gold') });
    const [silver, gold] = wallet.tiers.map((tier) => tier.key);

    const preview = await previewOf(client, wallet.id, [
      earnRow('base', 'percent', { none: 1, [silver ?? '']: 2 }),
    ]);

    expect(preview.map((tier) => [tier.tierKey, tier.total])).toEqual([
      [null, 1],
      [silver, 2],
      [gold, 0],
    ]);
  });

  it('caps a bonus row, and rounds the total as the table says, then to the wallet', async () => {
    const client = clientAs('org-se4');
    const wallet = addWallet('org-se4', { decimals: 1 });

    const capped = await previewOf(client, wallet.id, [
      earnRow('base', 'percent', { all: 2.5 }),
      earnRow('bonus', 'percent', { all: 10 }, { cap: 3 }),
    ]);

    expect(capped[0]?.total).toBe(5.5);
    expect(capped[0]?.breakdown[1]).toMatchObject({ points: 3, calc: { cap: 3 } });

    const floored = await previewOf(
      client,
      wallet.id,
      [earnRow('base', 'percent', { all: 2.5 })],
      10_000,
      'floor',
    );

    expect(floored[0]?.total).toBe(2);

    // Core takes whole points from a wallet without decimals: 5.5 earns 5.
    const whole = await previewOf(client, addWallet('org-se4').id, [
      earnRow('base', 'percent', { all: 2.5 }),
      earnRow('bonus', 'percent', { all: 10 }, { cap: 3 }),
    ]);

    expect(whole[0]?.total).toBe(5);
  });

  it('counts only the products a campaign allows, and skips discounted items when asked', async () => {
    const org = 'org-se5';
    const client = clientAs(org);
    const wallet = addWallet(org);
    const customer = customerIn(org);
    const tea = await addProduct(org, { name: 'Tea', price: 6_000 });
    const cake = await addProduct(org, { name: 'Cake', price: 4_000 });

    const campaign = await client.scoreCampaigns.create({
      title: 'Tea lovers',
      walletId: wallet.id,
      earnTable: tableOf([earnRow('base', 'percent', { all: 10 })]),
      restrictions: {
        productIds: [tea.id],
        excludeProductIds: [],
        categoryIds: [],
        excludeCategoryIds: [],
      },
      discountCheck: true,
    });

    const preview = (discounted: boolean) =>
      client.scoreCampaigns.earnPreview({
        ownerType: 'customer',
        ownerId: customer.id,
        rules: [{ campaignId: campaign.id }],
        purchase: {
          totalAmount: 10_000,
          paidAmount: 10_000,
          items: [
            { productId: tea.id, amount: 6_000, discounted },
            { productId: cake.id, amount: 4_000, discounted: false },
          ],
        },
      });

    // 10% of the tea's 6_000 is 6 points; the cake doesn't count.
    expect(await preview(false)).toEqual([
      { campaignId: campaign.id, points: 6, skips: [], error: null },
    ]);
    expect(await preview(true)).toMatchObject([
      { points: 0, skips: [{ reason: 'no-amount', amountSource: 'paid' }] },
    ]);
  });

  it('says why a draft campaign earns nothing instead of failing the others', async () => {
    const org = 'org-se6';
    const client = clientAs(org);
    const wallet = addWallet(org);
    const customer = customerIn(org);
    const table = tableOf([earnRow('base', 'percent', { all: 1 })]);

    const [draft, active] = await Promise.all([
      client.scoreCampaigns.create({
        title: 'Later',
        walletId: wallet.id,
        earnTable: table,
        status: 'draft',
      }),
      client.scoreCampaigns.create({ title: 'Now', walletId: wallet.id, earnTable: table }),
    ]);

    const previews = await client.scoreCampaigns.earnPreview({
      ownerType: 'customer',
      ownerId: customer.id,
      rules: [{ campaignId: draft.id }, { campaignId: active.id }],
      purchase: { totalAmount: 10_000, paidAmount: 10_000, items: [] },
    });

    expect(previews).toEqual([
      {
        campaignId: draft.id,
        points: 0,
        skips: [],
        error: 'Score campaign "Later" is draft, not active; activate it to give points',
      },
      { campaignId: active.id, points: 1, skips: [], error: null },
    ]);
  });
});
