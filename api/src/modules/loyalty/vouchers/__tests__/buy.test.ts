import { describe, expect, it } from 'vite-plus/test';
import { LOYALTY_EVENTS } from '#/loyalty-manifest.ts';
import { auditOf, clientAs, eventsOf } from '#/test/client.ts';
import { addCompany } from '#/test/fake-core.ts';
import { balanceOf, walletIn } from '../../__tests__/helpers.ts';
import { type Client, customerIn, discountCampaign } from './helpers.ts';

interface Shop {
  /** Points one voucher costs. */
  price: number;
  /** Points the customer starts with. */
  points: number;
  /** Vouchers one owner may get; none: no limit. */
  limit?: number | null;
}

/** A customer with `points` in a new wallet, and a campaign selling vouchers for `price` of them. */
const shop = async (client: Client, org: string, { price, points, limit = null }: Shop) => {
  const wallet = await walletIn(client);
  const ann = customerIn(org);

  await client.loyaltyAccounts.adjust({
    ownerType: 'customer',
    ownerId: ann.id,
    walletId: wallet.id,
    points,
    description: 'Start',
  });

  const campaign = await client.voucherCampaigns.create(
    discountCampaign({ buyScore: price, buyWalletId: wallet.id, ownerLimit: limit }),
  );

  return { wallet, ann, campaign, owner: { ownerType: 'customer' as const, ownerId: ann.id } };
};

describe('buying a voucher with points', () => {
  it('sells one voucher for its points, together or not at all', async () => {
    const org = 'org-vb1';
    const client = clientAs(org);
    const { wallet, ann, campaign, owner } = await shop(client, org, { price: 20, points: 30 });

    const bought = await client.vouchers.buy({ ...owner, campaignId: campaign.id });
    const voucher = await client.vouchers.get({ id: bought.voucherId });

    expect(voucher).toMatchObject({
      ownerId: ann.id,
      source: 'purchase',
      sourceId: bought.entryId,
      state: 'new',
    });
    expect((await balanceOf(client, ann.id, wallet.id)).balance).toBe(10);

    await expect(client.vouchers.buy({ ...owner, campaignId: campaign.id })).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'There are not enough points',
    });
    expect(
      (await client.vouchers.list({ ownerType: 'customer', ownerId: ann.id })).totalCount,
    ).toBe(1);
    expect((await balanceOf(client, ann.id, wallet.id)).balance).toBe(10);

    const types = (await eventsOf(org)).map((event) => event.type);

    expect(types).toEqual(
      expect.arrayContaining([LOYALTY_EVENTS.pointsSpent, LOYALTY_EVENTS.voucherIssued]),
    );
    expect(await auditOf(org)).toContain('sales.voucher.bought');
  });

  it('holds the owner to the campaign’s limit, taking no points for a refused one', async () => {
    const org = 'org-vb2';
    const client = clientAs(org);

    const { wallet, ann, campaign, owner } = await shop(client, org, {
      price: 5,
      points: 30,
      limit: 1,
    });

    await client.vouchers.buy({ ...owner, campaignId: campaign.id });

    await expect(client.vouchers.buy({ ...owner, campaignId: campaign.id })).rejects.toThrow(
      'Already got 1 voucher of this campaign',
    );
    expect((await balanceOf(client, ann.id, wallet.id)).balance).toBe(25);
  });

  it('refuses a campaign that sells none, or a buyer its wallet doesn’t hold', async () => {
    const org = 'org-vb3';
    const client = clientAs(org);
    const { campaign } = await shop(client, org, { price: 5, points: 30 });
    const free = await client.voucherCampaigns.create(discountCampaign({ title: 'Free' }));
    const ann = { ownerType: 'customer' as const, ownerId: customerIn(org).id };
    const mono = { ownerType: 'company' as const, ownerId: addCompany(org, 'Mono').id };

    await expect(client.vouchers.buy({ ...ann, campaignId: free.id })).rejects.toThrow(
      "Free doesn't sell vouchers for points",
    );
    await expect(client.vouchers.buy({ ...ann, campaignId: 'no-such' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(client.vouchers.buy({ ...mono, campaignId: campaign.id })).rejects.toThrow(
      'holds customer balances, not company',
    );
    expect((await client.vouchers.list({ ownerType: 'company' })).totalCount).toBe(0);
  });
});
