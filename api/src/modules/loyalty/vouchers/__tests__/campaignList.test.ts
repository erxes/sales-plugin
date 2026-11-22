import { describe, expect, it } from 'vite-plus/test';
import { auditOf, clientAs } from '#/test/client.ts';
import { voucherTo } from '../../assignments/__tests__/helpers.ts';
import { bonusCampaign, customerIn, discountCampaign, issueTo } from './helpers.ts';

describe('the voucher campaigns list', () => {
  it('lists newest first, by title, status and type, a page at a time', async () => {
    const client = clientAs('org-vc7');
    const spring = await client.voucherCampaigns.create(discountCampaign({ title: 'Spring sale' }));
    const coffee = await client.voucherCampaigns.create(bonusCampaign({ status: 'draft' }));
    const summer = await client.voucherCampaigns.create(discountCampaign({ title: 'Summer sale' }));

    const titles = async (input: Parameters<typeof client.voucherCampaigns.list>[0]) =>
      (await client.voucherCampaigns.list(input)).items.map((item) => item.title);

    expect(await titles({})).toEqual(['Summer sale', 'Free coffee', 'Spring sale']);
    expect(await titles({ search: 'SALE' })).toEqual(['Summer sale', 'Spring sale']);
    expect(await titles({ search: '%' })).toEqual([]);
    expect(await titles({ status: 'draft' })).toEqual(['Free coffee']);
    expect(await titles({ voucherType: 'discount', status: 'active' })).toEqual([
      'Summer sale',
      'Spring sale',
    ]);

    const first = await client.voucherCampaigns.list({ limit: 2 });

    expect(first.items.map((item) => item.id)).toEqual([summer.id, coffee.id]);
    expect(
      await client.voucherCampaigns.list({ limit: 2, cursor: first.nextCursor ?? undefined }),
    ).toEqual({
      items: [expect.objectContaining({ id: spring.id, issuedCount: 0, usedCount: 0 })],
      nextCursor: null,
    });
    expect(await client.voucherCampaigns.get({ id: coffee.id })).toMatchObject({
      title: 'Free coffee',
      issuedCount: 0,
      usedCount: 0,
    });
  });

  it('keeps each organisation to its own campaigns', async () => {
    const client = clientAs('org-vc8');
    const other = clientAs('org-vc8-other');
    const mine = await client.voucherCampaigns.create(discountCampaign());

    expect((await other.voucherCampaigns.list({})).items).toEqual([]);
    await expect(other.voucherCampaigns.get({ id: mine.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      other.voucherCampaigns.update({ id: mine.id, title: 'Taken' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await other.voucherCampaigns.remove({ ids: [mine.id] })).toEqual({
      removed: [],
      trashed: [],
    });
    expect(await client.voucherCampaigns.get({ id: mine.id })).toMatchObject({
      title: 'Birthday',
      status: 'active',
    });
  });

  it('counts the vouchers each campaign gave, cancelled ones too, and how many were used', async () => {
    const client = clientAs('org-vc9');
    const given = await client.voucherCampaigns.create(discountCampaign({ title: 'Given' }));

    await client.voucherCampaigns.create(bonusCampaign({ title: 'Idle' }));

    const holders = ['Bat', 'Dorj', 'Saraa'].map((name) => customerIn('org-vc9', name).id);
    const { issued } = await issueTo(client, given.id, holders);
    const [used = '', cancelled = ''] = issued;

    expect(issued).toHaveLength(3);

    await client.vouchers.markUsed({ id: used, note: 'At the spring fair' });
    await client.vouchers.cancel({ id: cancelled, reason: 'Given twice' });

    const { items } = await client.voucherCampaigns.list({});

    expect(
      items.map(({ title, issuedCount, usedCount }) => ({ title, issuedCount, usedCount })),
    ).toEqual([
      { title: 'Idle', issuedCount: 0, usedCount: 0 },
      { title: 'Given', issuedCount: 3, usedCount: 1 },
    ]);
    expect(await client.voucherCampaigns.get({ id: given.id })).toMatchObject({
      issuedCount: 3,
      usedCount: 1,
    });
  });

  it('deletes campaigns that gave nothing, and trashes ones that gave vouchers or an assignment gives', async () => {
    const client = clientAs('org-vc6');
    const unused = await client.voucherCampaigns.create(discountCampaign({ title: 'Unused' }));
    const assigned = await client.voucherCampaigns.create(discountCampaign({ title: 'Welcome' }));
    const given = await client.voucherCampaigns.create(discountCampaign({ title: 'Given' }));
    const { issued } = await issueTo(client, given.id, [customerIn('org-vc6').id]);

    // A draft assignment naming it: it has given nothing yet.
    await client.loyaltyAssignments.create(voucherTo(assigned.id, [customerIn('org-vc6')]));

    const { removed, trashed } = await client.voucherCampaigns.remove({
      ids: [unused.id, assigned.id, given.id, 'no-such-campaign'],
    });

    expect(removed).toEqual([unused.id]);
    expect(trashed.toSorted()).toEqual([assigned.id, given.id].toSorted());

    const { items } = await client.voucherCampaigns.list({});

    expect(items.map(({ id, status }) => ({ id, status }))).toEqual([
      { id: given.id, status: 'trash' },
      { id: assigned.id, status: 'trash' },
    ]);
    await expect(client.voucherCampaigns.get({ id: unused.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    // The trashed campaign's vouchers stay, with their history.
    expect(
      (await client.vouchers.list({ campaignId: given.id })).items.map((item) => item.id),
    ).toEqual(issued);
    expect(await auditOf('org-vc6')).toEqual(
      expect.arrayContaining(['sales.voucher_campaign.trashed', 'sales.voucher_campaign.removed']),
    );
  });
});
