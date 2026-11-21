import { describe, expect, it } from 'vite-plus/test';
import { LOYALTY_ACTIONS } from '#/loyalty-manifest.ts';
import { runAction } from '#/modules/automations/actions.ts';
import { clientAs } from '#/test/client.ts';
import { campaignIn, dealIn, pointsOf } from './helpers.ts';

// A deal of 20_000 on a wallet of 100 a point: 10% of what it paid with money earns.

const give = (
  client: ReturnType<typeof clientAs>,
  ownerId: string,
  walletId: string,
  points = 50,
) =>
  client.loyaltyAccounts.adjust({
    ownerType: 'customer',
    ownerId,
    walletId,
    points,
    description: 'Start',
  });

describe('deal points', () => {
  it('earns in the earning stage, restates an edit, and gives back in the refund stage', async () => {
    const org = 'org-sd1';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client);
    const { deal, open, won, lost, customer, tea } = await dealIn(client, org, campaign);

    expect(await pointsOf(client, customer.id, wallet.id)).toBe(0);

    await client.deals.move({ id: deal.id, stageId: won });
    expect(await pointsOf(client, customer.id, wallet.id)).toBe(20);

    // A third tea: the deal earns 30, the balance moves by the difference only.
    await client.dealLines.add({ dealId: deal.id, lines: [{ productId: tea.id, quantity: 1 }] });
    expect(await pointsOf(client, customer.id, wallet.id)).toBe(30);

    // Back to New: what it earned stands until a refund stage.
    await client.deals.move({ id: deal.id, stageId: open });
    expect(await pointsOf(client, customer.id, wallet.id)).toBe(30);

    await client.deals.move({ id: deal.id, stageId: lost });
    expect(await pointsOf(client, customer.id, wallet.id)).toBe(0);

    const entries = await client.loyaltyAccounts.ofTarget({
      targetType: 'deal',
      targetId: deal.id,
    });

    expect(entries.map((entry) => [entry.action, entry.points])).toEqual([
      ['add', 20],
      ['refund', -20],
      ['add', 30],
      ['refund', -30],
    ]);
  });

  it('pays with points under the spending rules; a repeat moves only the difference', async () => {
    const org = 'org-sd2';
    const client = clientAs(org);

    const { wallet, campaign } = await campaignIn(
      client,
      10,
      {},
      { spendRules: { minBalance: 10, maxShare: 20, step: 5 } },
    );

    const { deal, customer, points } = await dealIn(client, org, campaign);

    await give(client, customer.id, wallet.id);

    // 3_000 of 20_000 is 30 points.
    await client.deals.update({ id: deal.id, payments: { [points]: 3_000, cash: 17_000 } });
    expect(await pointsOf(client, customer.id, wallet.id)).toBe(20);

    await client.deals.update({ id: deal.id, payments: { [points]: 1_000, cash: 19_000 } });
    expect(await pointsOf(client, customer.id, wallet.id)).toBe(40);

    const refused = [
      // Over 20% of the deal.
      { [points]: 5_000, cash: 15_000 },
      // Not a multiple of the 5-point step.
      { [points]: 1_200, cash: 18_800 },
    ];

    await Promise.all(
      refused.map((payments) =>
        expect(client.deals.update({ id: deal.id, payments })).rejects.toMatchObject({
          code: 'BAD_REQUEST',
        }),
      ),
    );

    expect((await client.deals.get({ id: deal.id })).payments).toMatchObject({ [points]: 1_000 });
    expect(await pointsOf(client, customer.id, wallet.id)).toBe(40);

    expect(
      await client.loyaltyPoints.spendLimit({
        ownerType: 'customer',
        ownerId: customer.id,
        walletId: wallet.id,
        totalAmount: 20_000,
        target: { targetType: 'deal', targetId: deal.id },
      }),
    ).toEqual({
      walletName: wallet.name,
      balance: 50,
      pointValue: 100,
      step: 5,
      maxAmount: 4_000,
      blocked: null,
    });
  });

  it('earns on what was paid with money, as the preview said, and refunds a removed deal', async () => {
    const org = 'org-sd3';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client);
    const { deal, won, customer, tea, points } = await dealIn(client, org, campaign);

    await give(client, customer.id, wallet.id);
    await client.deals.update({ id: deal.id, payments: { [points]: 5_000, cash: 15_000 } });

    const [preview] = await client.scoreCampaigns.earnPreview({
      ownerType: 'customer',
      ownerId: customer.id,
      rules: [{ campaignId: campaign.id }],
      purchase: {
        totalAmount: 20_000,
        paidAmount: 15_000,
        items: [{ productId: tea.id, amount: 20_000, discounted: false }],
      },
      target: { targetType: 'deal', targetId: deal.id },
    });

    await client.deals.move({ id: deal.id, stageId: won });

    const earned = (
      await client.loyaltyAccounts.ofTarget({ targetType: 'deal', targetId: deal.id })
    ).find((entry) => entry.action === 'add');

    expect(preview?.points).toBe(15);
    expect(earned?.points).toBe(15);
    expect(await pointsOf(client, customer.id, wallet.id)).toBe(50 - 50 + 15);

    await client.deals.remove({ id: deal.id });
    expect(await pointsOf(client, customer.id, wallet.id)).toBe(50);
  });

  it('earns through an automation for the deal it names, once per run step', async () => {
    const org = 'org-sd4';
    const client = clientAs(org);
    const { wallet, campaign } = await campaignIn(client);
    const { deal, customer } = await dealIn(client, org, campaign);
    const caller = { orgId: org, userId: 'automation-owner' };

    const run = (key: string, input: Record<string, unknown>) =>
      runAction(caller, LOYALTY_ACTIONS.earnPoints, key, {
        input: { campaignId: campaign.id, ...input },
        context: { subject: { type: 'customer', id: customer.id } },
      });

    const first = await run('run-1:step-1', { dealId: deal.id });

    expect(first).toMatchObject({ points: 20 });
    expect(await run('run-1:step-1', { dealId: deal.id })).toEqual(first);
    // The same deal again: its earning is restated, not doubled.
    await run('run-2:step-1', { dealId: deal.id });
    expect(await pointsOf(client, customer.id, wallet.id)).toBe(20);

    expect(await run('run-3:step-1', {})).toEqual({
      points: 0,
      skipped: 'no paid amount',
    });
  });

  it('keeps campaigns to their organisation and their managers', async () => {
    const client = clientAs('org-sd5');
    const { campaign } = await campaignIn(client);
    const viewer = clientAs('org-sd5', ['sales.loyalty.view']);

    await expect(clientAs('org-sd6').scoreCampaigns.get({ id: campaign.id })).rejects.toMatchObject(
      { code: 'NOT_FOUND' },
    );
    expect((await viewer.scoreCampaigns.get({ id: campaign.id })).id).toBe(campaign.id);
    await expect(
      viewer.scoreCampaigns.update({ ...campaign, title: 'Mine' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
