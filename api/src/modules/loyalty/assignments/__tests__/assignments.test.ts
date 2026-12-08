import { describe, expect, it } from 'vite-plus/test';
import { ALL_PERMISSIONS, permission } from '#/core.ts';
import { auditOf, clientAs } from '#/test/client.ts';
import { addCompany } from '#/test/fake-core.ts';
import { campaign, staticCoupon } from '../../coupons/__tests__/helpers.ts';
import { addProgram, tiersOf } from '#/test/fake-loyalty.ts';
import { discountCampaign } from '../../vouchers/__tests__/helpers.ts';
import { customersIn, pointsTo, segmentOf } from './helpers.ts';

describe('loyalty assignments', () => {
  it('saves a draft that gives what its audience, reward and schedule need, and nothing else', async () => {
    const org = 'org-as1';
    const client = clientAs(org);
    const program = await addProgram(org);
    const segment = segmentOf(org, customersIn(org, 3));

    const created = await client.loyaltyAssignments.create(
      pointsTo(segment.id, program.id, {
        // Picked owners and a tier are not what a points reward to a segment uses.
        ownerIds: ['someone'],
        tier: 'gold',
        description: 'Thanks for joining',
      }),
    );

    expect(created).toMatchObject({
      title: 'Welcome bonus',
      status: 'draft',
      ownerType: 'customer',
      audience: 'segment',
      segmentId: segment.id,
      ownerIds: [],
      reward: 'points',
      programId: program.id,
      points: 500,
      tier: null,
      couponCampaignId: null,
      voucherCampaignId: null,
      schedule: 'once',
      lastRunAt: null,
      createdBy: `user-${org}`,
      awarded: 0,
      skipped: 0,
      failed: 0,
    });
    expect(await client.loyaltyAssignments.get({ id: created.id })).toEqual(created);
    expect(await client.loyaltyAssignments.runs({ assignmentId: created.id })).toEqual({
      items: [],
      nextCursor: null,
    });
    expect(await auditOf(org)).toContain('sales.loyalty_assignment.created');

    const picked = await client.loyaltyAssignments.create(
      pointsTo(segment.id, program.id, { audience: 'owners', ownerIds: ['a', 'b', 'a'] }),
    );

    expect(picked).toMatchObject({ audience: 'owners', segmentId: null, ownerIds: ['a', 'b'] });
  });

  it('says what is missing or wrong before saving', async () => {
    const org = 'org-as2';
    const client = clientAs(org);
    const program = await addProgram(org, { tiers: tiersOf('Silver') });
    const segment = segmentOf(org, customersIn(org, 1));
    const shared = await staticCoupon(client, 'ALL');

    const create = (fields: Parameters<typeof pointsTo>[2]) =>
      client.loyaltyAssignments.create(pointsTo(segment.id, program.id, fields));

    await expect(create({ audience: 'owners' })).rejects.toThrow('Pick who gets it');
    await expect(create({ segmentId: null })).rejects.toThrow('Pick a segment');
    await expect(create({ ownerType: 'user' })).rejects.toThrow(
      'Team members have no segments: pick them instead',
    );
    // Team members hold no points.
    await expect(
      create({ audience: 'owners', ownerIds: ['u1'], ownerType: 'user' }),
    ).rejects.toThrow('Team members hold no points: give them a coupon or a voucher');
    await expect(create({ programId: null })).rejects.toThrow('Pick a programme');
    // Core's programme must list sales, and its tiers be set by sales for a tier reward.
    const unshared = await addProgram(org, { plugins: ['ecommerce'] });

    await expect(create({ programId: unshared.id })).rejects.toThrow('no longer lists Sales');

    const measured = await addProgram(org, {
      tiers: [{ key: 'silver', name: 'Silver', minPoints: 0 }],
    });

    await expect(
      create({ programId: measured.id, reward: 'tier', tier: 'silver' }),
    ).rejects.toThrow(`"${measured.name}" tiers follow the points owners earn`);
    await expect(create({ points: null })).rejects.toThrow('Points must be more than zero');
    await expect(create({ points: 0 })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    // Points are whole.
    await expect(create({ points: 2.5 })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(create({ reward: 'tier', tier: 'gold' })).rejects.toThrow(
      `"gold" is not a tier of ${program.name}`,
    );
    await expect(create({ reward: 'coupon' })).rejects.toThrow('Pick a coupon campaign');
    await expect(create({ reward: 'coupon', couponCampaignId: shared.id })).rejects.toThrow(
      "Spring has one code for everyone, so it can't give each their own",
    );
    await expect(
      create({ audience: 'owners', ownerIds: ['a'], schedule: 'daily' }),
    ).rejects.toThrow('Only a segment can run daily: picked owners never change');
    await expect(
      create({
        schedule: 'daily',
        runAt: new Date('2026-12-02T00:00:00Z'),
        endsAt: new Date('2026-12-01T00:00:00Z'),
      }),
    ).rejects.toThrow('The end comes after the first run');

    const [silver] = program.tiers;
    const tier = await create({ reward: 'tier', tier: silver?.key ?? null, points: 7 });

    expect(tier).toMatchObject({ reward: 'tier', tier: silver?.key, points: null });

    const codes = await client.couponCampaigns.create(campaign({ title: 'Gift' }));
    const coupon = await create({ reward: 'coupon', couponCampaignId: codes.id });

    expect(coupon).toMatchObject({ reward: 'coupon', programId: null, couponCampaignId: codes.id });

    await expect(create({ reward: 'voucher' })).rejects.toThrow('Pick a voucher campaign');
    await expect(
      create({ reward: 'voucher', voucherCampaignId: 'no-such-campaign' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', message: 'No such voucher campaign' });

    const trashed = await client.voucherCampaigns.create(discountCampaign({ title: 'Old' }));

    await client.voucherCampaigns.update({ id: trashed.id, status: 'trash' });
    await expect(create({ reward: 'voucher', voucherCampaignId: trashed.id })).rejects.toThrow(
      'Voucher campaign Old is in the trash',
    );

    // Another organisation's campaign is not one this organisation has.
    const theirs = await clientAs('org-as2-other').voucherCampaigns.create(discountCampaign());

    await expect(create({ reward: 'voucher', voucherCampaignId: theirs.id })).rejects.toMatchObject(
      { code: 'NOT_FOUND' },
    );

    const vouchers = await client.voucherCampaigns.create(discountCampaign());
    const voucher = await create({ reward: 'voucher', voucherCampaignId: vouchers.id });

    expect(voucher).toMatchObject({
      reward: 'voucher',
      programId: null,
      points: null,
      couponCampaignId: null,
      voucherCampaignId: vouchers.id,
    });
  });

  it('keeps a draft editable, and archived ones as they are', async () => {
    const org = 'org-as3';
    const client = clientAs(org);
    const program = await addProgram(org);
    const companies = await addProgram(org, { name: 'Partners' });
    const segment = segmentOf(org, customersIn(org, 2));
    const fields = pointsTo(segment.id, program.id);
    const draft = await client.loyaltyAssignments.create(fields);

    const changed = await client.loyaltyAssignments.update({
      ...fields,
      id: draft.id,
      title: 'Company bonus',
      ownerType: 'company',
      audience: 'owners',
      ownerIds: [addCompany(org, 'Mono').id],
      programId: companies.id,
      points: 50,
    });

    expect(changed).toMatchObject({ title: 'Company bonus', ownerType: 'company', points: 50 });
    expect(changed.updatedBy).toBe(`user-${org}`);

    await client.loyaltyAssignments.archive({ id: draft.id });
    await expect(
      client.loyaltyAssignments.update({ ...fields, id: draft.id }),
    ).rejects.toMatchObject({ code: 'CONFLICT', message: 'An archived assignment can’t change' });
    await expect(client.loyaltyAssignments.activate({ id: draft.id })).rejects.toThrow(
      'An archived assignment can’t run',
    );
    await expect(client.loyaltyAssignments.runNow({ id: draft.id })).rejects.toThrow(
      'An archived assignment can’t run',
    );
    await expect(
      client.loyaltyAssignments.update({ ...fields, id: 'missing' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('lists the newest first, by title and status', async () => {
    const org = 'org-as4';
    const client = clientAs(org);
    const program = await addProgram(org);
    const segment = segmentOf(org, customersIn(org, 1));
    const titles = ['Spring gift', 'Summer gift', 'Birthday points'];

    const [spring, summer, birthday] = await titles.reduce<Promise<{ id: string }[]>>(
      async (made, title) => [
        ...(await made),
        await client.loyaltyAssignments.create(pointsTo(segment.id, program.id, { title })),
      ],
      Promise.resolve([]),
    );

    await client.loyaltyAssignments.archive({ id: summer?.id ?? '' });

    const all = await client.loyaltyAssignments.list({});

    expect(all.items.map((item) => item.id)).toEqual([birthday?.id, summer?.id, spring?.id]);
    expect(all.totalCount).toBe(3);

    const gifts = await client.loyaltyAssignments.list({ search: 'GIFT', status: 'draft' });

    expect(gifts).toMatchObject({ items: [{ id: spring?.id }], totalCount: 1 });

    const first = await client.loyaltyAssignments.list({ limit: 2 });

    const second = await client.loyaltyAssignments.list({
      limit: 2,
      cursor: first.nextCursor ?? '',
    });

    expect(second.items.map((item) => item.id)).toEqual([spring?.id]);
    expect(second.nextCursor).toBeNull();

    // Another organisation sees none of them.
    expect((await clientAs('org-as4-other').loyaltyAssignments.list({})).items).toEqual([]);
    await expect(
      clientAs('org-as4-other').loyaltyAssignments.get({ id: spring?.id ?? '' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('previews how many an unsaved audience reaches, and the first few', async () => {
    const org = 'org-as5';
    const client = clientAs(org);
    const customers = customersIn(org, 7);
    const segment = segmentOf(org, customers.slice(1));

    expect(
      await client.loyaltyAssignments.preview({
        ownerType: 'customer',
        audience: 'segment',
        segmentId: segment.id,
      }),
    ).toEqual({
      count: 6,
      capped: false,
      ownerIds: customers.slice(1, 6).map((customer) => customer.id),
    });
    expect(
      await client.loyaltyAssignments.preview({
        ownerType: 'user',
        audience: 'owners',
        ownerIds: ['u1', 'u2', 'u1'],
      }),
    ).toEqual({ count: 2, capped: false, ownerIds: ['u1', 'u2'] });
    // The segment is a customer view: as companies it is not one core shares.
    await expect(
      client.loyaltyAssignments.preview({
        ownerType: 'company',
        audience: 'segment',
        segmentId: segment.id,
      }),
    ).rejects.toThrow('The segment is no longer shared in Contacts');
    await expect(
      client.loyaltyAssignments.preview({ ownerType: 'customer', audience: 'owners' }),
    ).rejects.toThrow('Pick who gets it');
  });

  it('lets members without the permission read but not change or run them', async () => {
    const org = 'org-as6';
    const client = clientAs(org);
    const program = await addProgram(org);
    const segment = segmentOf(org, customersIn(org, 1));
    const draft = await client.loyaltyAssignments.create(pointsTo(segment.id, program.id));
    const manage = permission('loyalty_assignment.manage');

    const reader = clientAs(
      org,
      ALL_PERMISSIONS.filter((each) => each !== manage),
      'reader',
    );

    expect((await reader.loyaltyAssignments.list({})).items).toHaveLength(1);
    await expect(
      reader.loyaltyAssignments.create(pointsTo(segment.id, program.id)),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(reader.loyaltyAssignments.activate({ id: draft.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(reader.loyaltyAssignments.runNow({ id: draft.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(
      clientAs(org, [manage], 'no-view').loyaltyAssignments.list({}),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
