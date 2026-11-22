import { describe, expect, it } from 'vite-plus/test';
import { clientAs } from '#/test/client.ts';
import { campaignIn, dealIn } from '../scores/__tests__/helpers.ts';
import { bonusCampaign, discountCampaign } from '../vouchers/__tests__/helpers.ts';

const byTitle = (a: { title: string }, b: { title: string }) => a.title.localeCompare(b.title);

describe('the loyalty overview', () => {
  it('shows each wallet’s members, campaigns, payments and tier setters, and the campaigns that run', async () => {
    const org = 'org-ov1';
    const client = clientAs(org);

    const { wallet, campaign } = await campaignIn(
      client,
      10,
      {},
      { tiers: [{ name: 'Silver' }, { name: 'Gold' }] },
    );

    const { deal, won } = await dealIn(client, org, campaign);

    await client.deals.move({ id: deal.id, stageId: won });

    const idle = await client.scoreCampaigns.create({ title: 'Idle', walletId: wallet.id });

    await client.pos.create({
      name: 'Front till',
      earnTier: {
        walletId: wallet.id,
        bands: [{ tier: wallet.tiers[0]?.key ?? '', min: 0, max: null }],
        onlyUpgrade: false,
      },
    });

    // Two voucher campaigns run; a draft doesn't.
    await client.voucherCampaigns.create(discountCampaign());
    await client.voucherCampaigns.create(bonusCampaign());
    await client.voucherCampaigns.create(discountCampaign({ title: 'Later', status: 'draft' }));

    const overview = await client.loyaltyOverview.get();

    const wallets = overview.wallets.map((row) => ({
      ...row,
      campaigns: row.campaigns.toSorted(byTitle),
    }));

    expect({ ...overview, wallets }).toEqual({
      wallets: [
        {
          id: wallet.id,
          name: wallet.name,
          ownerType: 'customer',
          tierCount: 2,
          tierMeasure: null,
          members: 1,
          held: 20,
          campaigns: [
            { id: campaign.id, title: campaign.title, earnsNowhere: false },
            { id: idle.id, title: 'Idle', earnsNowhere: true },
          ].toSorted(byTitle),
          payments: ['Pipeline'],
          tierRules: 0,
          tierPos: ['Front till'],
        },
      ],
      activeCouponCampaigns: 0,
      activeVoucherCampaigns: 2,
    });
    expect(await clientAs('org-ov1-other').loyaltyOverview.get()).toEqual({
      wallets: [],
      activeCouponCampaigns: 0,
      activeVoucherCampaigns: 0,
    });
  });
});
