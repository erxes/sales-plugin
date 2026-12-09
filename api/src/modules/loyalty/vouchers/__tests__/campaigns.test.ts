import { describe, expect, it } from 'vite-plus/test';
import { permission } from '#/core.ts';
import { auditOf, clientAs } from '#/test/client.ts';
import { addProgram, loyalty } from '#/test/fake-loyalty.ts';
import {
  bonusCampaign,
  type CampaignInput,
  customerIn,
  day,
  discountCampaign,
  issueTo,
  now,
} from './helpers.ts';

describe('voucher campaigns', () => {
  it('keeps what its type gives, leaves empty dates open, and drops what the type never uses', async () => {
    const client = clientAs('org-vc1');

    const discount = await client.voucherCampaigns.create(
      discountCampaign({ bonusProductId: 'product-tea', bonusCount: 3 }),
    );

    expect(discount).toMatchObject({
      title: 'Birthday',
      status: 'active',
      voucherType: 'discount',
      kind: 'percent',
      value: 10,
      bonusProductId: null,
      bonusCount: null,
      startDate: null,
      endDate: null,
      finishDateOfUse: null,
      ownerLimit: null,
      ownerLimitPeriod: 'campaign',
      validityCount: null,
      validityUnit: 'month',
      buyScore: null,
      createdBy: 'user-org-vc1',
    });

    // A bonus voucher gives its product on any of the owner's sales: no discount, no restrictions.
    const bonus = await client.voucherCampaigns.create(
      bonusCampaign({
        kind: 'amount',
        value: 5000,
        restrictions: { minimumSpend: 10_000, productIds: ['product-tea'] },
        ownerLimit: 1,
        ownerLimitPeriod: 'month',
        validityCount: 2,
        validityUnit: 'week',
      }),
    );

    expect(bonus).toMatchObject({
      voucherType: 'bonus',
      kind: null,
      value: 0,
      bonusProductId: 'product-coffee',
      bonusCount: 2,
      restrictions: { minimumSpend: null, productIds: [] },
      ownerLimit: 1,
      ownerLimitPeriod: 'month',
      validityCount: 2,
      validityUnit: 'week',
    });

    expect(await auditOf('org-vc1')).toEqual([
      'sales.voucher_campaign.created',
      'sales.voucher_campaign.created',
    ]);
  });

  it.each<[string, Partial<CampaignInput>, string]>([
    [
      'an end before its start',
      { startDate: new Date(now), endDate: new Date(now - day) },
      'The end date must be after the start date',
    ],
    [
      'vouchers that stop working before it stops giving them',
      { endDate: new Date(now + 2 * day), finishDateOfUse: new Date(now + day) },
      'The finish date of use must be after the end date',
    ],
    [
      'a discount of no kind',
      { kind: null },
      'Choose whether the voucher takes an amount or a percent',
    ],
    ['a discount of nothing', { value: 0 }, 'A discount voucher must take something off'],
    ['over 100%', { value: 120 }, 'A percent voucher takes at most 100%'],
    [
      'part of the smallest unit',
      { kind: 'amount', value: 10.5 },
      'An amount is a whole number of the smallest unit',
    ],
    [
      'a bonus without its product',
      bonusCampaign({ bonusProductId: null }),
      'Choose the bonus product and how many units the voucher gives',
    ],
    [
      'a bonus without its count',
      bonusCampaign({ bonusCount: null }),
      'Choose the bonus product and how many units the voucher gives',
    ],
    [
      'spends the wrong way round',
      { restrictions: { minimumSpend: 50_000, maximumSpend: 10_000 } },
      'The minimum spend must be under the maximum spend',
    ],
    [
      'points without a programme',
      { buyScore: 100 },
      'Choose the programme whose points buy a voucher',
    ],
  ])('refuses %s', async (_case, fields, message) => {
    const client = clientAs('org-vc2');

    await expect(client.voucherCampaigns.create(discountCampaign(fields))).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message,
    });
    expect((await client.voucherCampaigns.list({})).items).toEqual([]);
  });

  it('sells vouchers for the points of a live programme only', async () => {
    const client = clientAs('org-vc3');
    const program = await addProgram('org-vc3', { name: 'Points' });

    expect(
      await client.voucherCampaigns.create(
        discountCampaign({ buyScore: 100, buyProgramId: program.id }),
      ),
    ).toMatchObject({ buyScore: 100, buyProgramId: program.id });

    // Not for sale, it keeps no programme.
    expect(
      await client.voucherCampaigns.create(discountCampaign({ buyProgramId: program.id })),
    ).toMatchObject({ buyScore: null, buyProgramId: null });

    await loyalty
      .forOrg('org-vc3', { member: 'member-1' })
      .loyaltyPrograms.archive({ id: program.id });

    await expect(
      client.voucherCampaigns.create(discountCampaign({ buyScore: 100, buyProgramId: program.id })),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Loyalty programme "Points" is archived',
    });

    // A programme that no longer lists sales in core sells nothing either.
    const shared = await addProgram('org-vc3', { name: 'Shop points', plugins: ['ecommerce'] });

    await expect(
      client.voucherCampaigns.create(discountCampaign({ buyScore: 100, buyProgramId: shared.id })),
    ).rejects.toThrow('no longer lists Sales');
  });

  it('changes only the fields sent and checks the campaign as it ends up', async () => {
    const client = clientAs('org-vc4');

    const created = await client.voucherCampaigns.create(
      discountCampaign({
        description: 'For the customer’s birthday',
        startDate: new Date(now),
        restrictions: { minimumSpend: 10_000 },
      }),
    );

    const renamed = await client.voucherCampaigns.update({ id: created.id, title: 'Name day' });

    expect(renamed).toMatchObject({
      title: 'Name day',
      description: 'For the customer’s birthday',
      startDate: created.startDate,
      kind: 'percent',
      value: 10,
      restrictions: { minimumSpend: 10_000 },
      updatedBy: 'user-org-vc4',
    });
    expect(renamed.updatedAt.getTime()).toBeGreaterThan(created.updatedAt.getTime());

    await expect(
      client.voucherCampaigns.update({ id: created.id, endDate: new Date(now - day) }),
    ).rejects.toThrow('The end date must be after the start date');
    // Restrictions are one field: sent, they replace the campaign's.
    await expect(
      client.voucherCampaigns.update({
        id: created.id,
        restrictions: { minimumSpend: 10_000, maximumSpend: 5000 },
      }),
    ).rejects.toThrow('The minimum spend must be under the maximum spend');
    await expect(client.voucherCampaigns.update({ id: created.id, value: 150 })).rejects.toThrow(
      'A percent voucher takes at most 100%',
    );

    // Its type changes while it has given nothing; a bonus needs its product and count.
    await expect(
      client.voucherCampaigns.update({ id: created.id, voucherType: 'bonus' }),
    ).rejects.toThrow('Choose the bonus product and how many units the voucher gives');

    const bonus = await client.voucherCampaigns.update({
      id: created.id,
      voucherType: 'bonus',
      bonusProductId: 'product-cake',
      bonusCount: 1,
    });

    expect(bonus).toMatchObject({
      voucherType: 'bonus',
      kind: null,
      value: 0,
      bonusProductId: 'product-cake',
      bonusCount: 1,
      restrictions: { minimumSpend: null },
    });

    // Null opens a date again.
    expect(await client.voucherCampaigns.update({ id: created.id, startDate: null })).toMatchObject(
      { startDate: null, title: 'Name day' },
    );

    expect(await auditOf('org-vc4')).toEqual([
      'sales.voucher_campaign.created',
      'sales.voucher_campaign.changed',
      'sales.voucher_campaign.changed',
      'sales.voucher_campaign.changed',
    ]);
  });

  it('keeps a programme archived since it was chosen, and refuses moving the sale to an archived one', async () => {
    const client = clientAs('org-vc5');
    const kept = await addProgram('org-vc5');
    const archived = await addProgram('org-vc5', { name: 'Old points' });

    const sold = await client.voucherCampaigns.create(
      discountCampaign({ buyScore: 50, buyProgramId: kept.id }),
    );

    await loyalty
      .forOrg('org-vc5', { member: 'member-1' })
      .loyaltyPrograms.archive({ id: kept.id });
    await loyalty
      .forOrg('org-vc5', { member: 'member-1' })
      .loyaltyPrograms.archive({ id: archived.id });

    expect(
      await client.voucherCampaigns.update({ id: sold.id, title: 'Renamed', buyScore: 60 }),
    ).toMatchObject({ title: 'Renamed', buyScore: 60, buyProgramId: kept.id });

    await expect(
      client.voucherCampaigns.update({ id: sold.id, buyProgramId: archived.id }),
    ).rejects.toThrow('Loyalty programme "Old points" is archived');

    expect(await client.voucherCampaigns.update({ id: sold.id, buyScore: null })).toMatchObject({
      buyScore: null,
      buyProgramId: null,
    });
  });

  it('keeps its type once it has given a voucher, and changes the rest', async () => {
    const client = clientAs('org-vc6');
    const campaign = await client.voucherCampaigns.create(discountCampaign());

    const { issued } = await issueTo(client, campaign.id, [customerIn('org-vc6').id]);

    expect(issued).toHaveLength(1);

    await expect(
      client.voucherCampaigns.update({
        id: campaign.id,
        voucherType: 'bonus',
        bonusProductId: 'product-cake',
        bonusCount: 1,
      }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Birthday has given vouchers, so it stays a discount campaign',
    });

    // Its vouchers keep what they were given, so what new ones give may still change.
    expect(
      await client.voucherCampaigns.update({
        id: campaign.id,
        voucherType: 'discount',
        kind: 'amount',
        value: 5000,
      }),
    ).toMatchObject({ voucherType: 'discount', kind: 'amount', value: 5000 });
  });

  it('refuses members without the voucher permissions', async () => {
    const owner = clientAs('org-vc9');
    const viewer = clientAs('org-vc9', [permission('voucher.view')]);
    const couponManager = clientAs('org-vc9', [permission('coupon.manage')]);
    const campaign = await owner.voucherCampaigns.create(discountCampaign());
    const forbidden = { code: 'FORBIDDEN' };

    expect((await viewer.voucherCampaigns.list({})).items.map((item) => item.id)).toEqual([
      campaign.id,
    ]);
    await expect(viewer.voucherCampaigns.create(discountCampaign())).rejects.toMatchObject(
      forbidden,
    );
    await expect(
      viewer.voucherCampaigns.update({ id: campaign.id, title: 'Mine' }),
    ).rejects.toMatchObject(forbidden);
    await expect(viewer.voucherCampaigns.remove({ ids: [campaign.id] })).rejects.toMatchObject(
      forbidden,
    );
    await expect(couponManager.voucherCampaigns.list({})).rejects.toMatchObject(forbidden);
    await expect(couponManager.voucherCampaigns.get({ id: campaign.id })).rejects.toMatchObject(
      forbidden,
    );
  });
});
