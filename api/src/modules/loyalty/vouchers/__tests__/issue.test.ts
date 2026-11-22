import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { LOYALTY_EVENTS, LOYALTY_TIMELINE } from '#/loyalty-manifest.ts';
import { auditOf, clientAs, eventsOf } from '#/test/client.ts';
import { walletIn } from '../../__tests__/helpers.ts';
import {
  atTime,
  customerIn,
  day,
  discountCampaign,
  issueTo,
  near,
  now,
  voucherFor,
} from './helpers.ts';

afterEach(() => {
  vi.useRealTimers();
});

describe('giving vouchers', () => {
  it('gives each owner one voucher that keeps its campaign’s terms', async () => {
    const org = 'org-vi1';
    const client = clientAs(org);
    const [ann, bat] = [customerIn(org, 'Ann'), customerIn(org, 'Bat')];

    const campaign = await client.voucherCampaigns.create(
      discountCampaign({
        validityCount: 2,
        validityUnit: 'week',
        restrictions: { minimumSpend: 50_000 },
      }),
    );

    const { issued, refused } = await issueTo(client, campaign.id, [ann.id, bat.id, ann.id]);

    expect(issued).toHaveLength(2);
    expect(refused).toEqual([]);

    // A later change of the campaign changes no voucher it gave.
    await client.voucherCampaigns.update({ id: campaign.id, value: 25 });

    const { items, totalCount } = await client.vouchers.list({ campaignId: campaign.id });

    expect(totalCount).toBe(2);
    expect(new Set(items.map((item) => item.ownerId))).toEqual(new Set([ann.id, bat.id]));

    for (const item of items) {
      expect(item).toMatchObject({
        ownerType: 'customer',
        status: 'new',
        state: 'new',
        voucherType: 'discount',
        kind: 'percent',
        value: 10,
        restrictions: { minimumSpend: 50_000, productIds: [] },
        source: 'manual',
        createdBy: `user-${org}`,
        campaignTitle: 'Birthday',
      });
      expect(near(item.endsAt, now + 14 * day)).toBe(true);
      expect(item.expiresAt).toEqual(item.endsAt);
    }

    const voucher = await client.vouchers.get({ id: issued[0] ?? '' });

    expect(voucher.uses).toEqual([]);
    expect(voucher.history).toMatchObject([
      { action: 'issued', createdBy: `user-${org}`, note: '', targetType: null },
    ]);
    expect(await auditOf(org)).toContain('sales.voucher.issued');
  });

  it('tells the owner’s loyalty account when they have one, else the owner alone', async () => {
    const org = 'org-vi2';
    const client = clientAs(org);
    const wallet = await walletIn(client);
    const [ann, bat] = [customerIn(org, 'Ann'), customerIn(org, 'Bat')];

    const account = await client.loyaltyAccounts.adjust({
      ownerType: 'customer',
      ownerId: ann.id,
      walletId: wallet.id,
      points: 5,
      description: 'Welcome',
    });

    const campaign = await client.voucherCampaigns.create(discountCampaign());
    const { issued } = await issueTo(client, campaign.id, [ann.id, bat.id]);

    const events = (await eventsOf(org)).filter(
      (event) => event.type === LOYALTY_EVENTS.voucherIssued,
    );

    expect(events).toHaveLength(2);
    expect(events.find((event) => event.subjectId === ann.id)).toMatchObject({
      entityType: LOYALTY_TIMELINE,
      entityId: account.id,
      summary: 'gave voucher Birthday',
      payload: { campaignId: campaign.id, campaignTitle: 'Birthday', voucherType: 'discount' },
    });
    expect(events.find((event) => event.subjectId === bat.id)).toMatchObject({
      entityType: null,
      entityId: null,
    });
    expect(new Set(events.map((event) => event.payload.voucherId))).toEqual(new Set(issued));
  });

  it('takes the end the member gives, if it is later than now and within the use', async () => {
    const org = 'org-vi3';
    const client = clientAs(org);
    const ann = customerIn(org);

    const campaign = await client.voucherCampaigns.create(
      discountCampaign({ validityCount: 1, finishDateOfUse: new Date(now + 30 * day) }),
    );

    const endsAt = new Date(now + 10 * day);
    const { issued } = await issueTo(client, campaign.id, [ann.id], { endsAt });

    expect((await client.vouchers.get({ id: issued[0] ?? '' })).endsAt).toEqual(endsAt);

    await expect(
      issueTo(client, campaign.id, [ann.id], { endsAt: new Date(now - day) }),
    ).rejects.toThrow('A voucher must end in the future');
    await expect(
      issueTo(client, campaign.id, [ann.id], { endsAt: new Date(now + 40 * day) }),
    ).rejects.toThrow('No voucher of Birthday works past its finish date of use');
  });

  it('refuses a campaign that is not giving vouchers', async () => {
    const org = 'org-vi4';
    const client = clientAs(org);
    const ann = customerIn(org);

    const refusal = async (fields: Parameters<typeof discountCampaign>[0]) => {
      const campaign = await client.voucherCampaigns.create(discountCampaign(fields));

      return issueTo(client, campaign.id, [ann.id]).catch((error: unknown) => error);
    };

    expect(await refusal({ status: 'draft' })).toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Birthday is not active',
    });
    expect(await refusal({ startDate: new Date(now + day) })).toMatchObject({
      message: 'Birthday has not started yet',
    });
    expect(
      await refusal({ startDate: new Date(now - 9 * day), endDate: new Date(now - day) }),
    ).toMatchObject({ message: 'Birthday has ended' });
    // No end of its own, but its vouchers stopped working: one given now never would.
    expect(await refusal({ finishDateOfUse: new Date(now - day) })).toMatchObject({
      message: "Birthday's vouchers stopped working",
    });
    await expect(issueTo(client, 'no-such-campaign', [ann.id])).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect((await client.vouchers.list({})).totalCount).toBe(0);
  });

  it('holds each owner to the campaign’s limit, skipping those at it among many', async () => {
    const org = 'org-vi5';
    const client = clientAs(org);
    const [ann, bat] = [customerIn(org, 'Ann'), customerIn(org, 'Bat')];
    const campaign = await client.voucherCampaigns.create(discountCampaign({ ownerLimit: 1 }));
    const [annVoucher = ''] = (await issueTo(client, campaign.id, [ann.id])).issued;

    await expect(issueTo(client, campaign.id, [ann.id])).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Already got 1 voucher of this campaign',
    });

    const many = await issueTo(client, campaign.id, [ann.id, bat.id]);

    expect(many.issued).toHaveLength(1);
    expect(many.refused).toEqual([
      { ownerType: 'customer', ownerId: ann.id, reason: 'Already got 1 voucher of this campaign' },
    ]);

    // A cancelled voucher was taken back: it no longer counts.
    await client.vouchers.cancel({ id: annVoucher, reason: 'Given by mistake' });

    expect((await issueTo(client, campaign.id, [ann.id])).issued).toHaveLength(1);
  });

  it('never lets two gifts side by side pass the limit together', async () => {
    const org = 'org-vi6';
    const client = clientAs(org);
    const ann = customerIn(org);
    const campaign = await client.voucherCampaigns.create(discountCampaign({ ownerLimit: 1 }));
    const side = Array.from({ length: 8 });

    // Reads side by side first, so each gift finds a connection open and they truly overlap.
    await Promise.all(side.map(() => client.vouchers.list({})));

    const results = await Promise.allSettled(
      side.map(() => issueTo(client, campaign.id, [ann.id])),
    );

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(
      (await client.vouchers.list({ ownerType: 'customer', ownerId: ann.id })).totalCount,
    ).toBe(1);
  });

  it('counts a monthly or yearly limit from the start of the month or year', async () => {
    const org = 'org-vi7';
    const client = clientAs(org);
    const ann = customerIn(org);
    const march = new Date('2030-03-10T04:00:00Z');
    const april = new Date('2030-04-10T04:00:00Z');

    const monthly = await atTime(march, async () => {
      const campaign = await client.voucherCampaigns.create(
        discountCampaign({ ownerLimit: 1, ownerLimitPeriod: 'month' }),
      );

      await issueTo(client, campaign.id, [ann.id]);

      return campaign;
    });

    const again = () =>
      issueTo(client, monthly.id, [ann.id]).then(
        ({ issued }) => issued.length,
        (error: unknown) => (error instanceof Error ? error.message : 'refused'),
      );

    expect(await atTime(march, again)).toBe('Already got 1 voucher of this campaign this month');
    expect(await atTime(april, again)).toBe(1);
    expect(await atTime(april, again)).toBe('Already got 1 voucher of this campaign this month');

    const yearly = await client.voucherCampaigns.create(
      discountCampaign({ title: 'Yearly', ownerLimit: 2, ownerLimitPeriod: 'year' }),
    );

    const yearlyAgain = () =>
      issueTo(client, yearly.id, [ann.id]).then(
        ({ issued }) => issued.length,
        (error: unknown) => (error instanceof Error ? error.message : 'refused'),
      );

    expect(await atTime(march, yearlyAgain)).toBe(1);
    expect(await atTime(april, yearlyAgain)).toBe(1);
    expect(await atTime(april, yearlyAgain)).toBe(
      'Already got 2 vouchers of this campaign this year',
    );
    expect(await atTime(new Date('2031-01-10T04:00:00Z'), yearlyAgain)).toBe(1);
  });

  it('gives a voucher no end of its own without the campaign’s validity', async () => {
    const org = 'org-vi8';

    const { voucher, campaign } = await voucherFor(clientAs(org), org, {
      endDate: new Date(now + 5 * day),
    });

    expect(voucher).toMatchObject({ endsAt: null, state: 'new', campaignId: campaign.id });
    expect(voucher.expiresAt).toEqual(campaign.endDate);
  });
});
