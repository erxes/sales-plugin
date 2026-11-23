import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { clientAs, listFilter } from '#/test/client.ts';
import { atTime, customerIn, day, discountCampaign, issueTo, near, now } from './helpers.ts';

// A voucher works until its own end, else its campaign's finish date of use, else the campaign's
// end, and never past the finish date of use. Expired is read from those dates, never written.

afterEach(() => {
  vi.useRealTimers();
});

const idsOf = (page: { items: { id: string }[] }) => page.items.map((item) => item.id).toSorted();

describe('when a voucher stops working', () => {
  it('reads expired from the dates, keeping the status it has', async () => {
    const org = 'org-vs1';
    const client = clientAs(org);
    const ann = customerIn(org);

    // Given 40 days ago: one for a day, one until its campaign ended 35 days ago.
    const expired = await atTime(new Date(now - 40 * day), async () => {
      const short = await client.voucherCampaigns.create(
        discountCampaign({ title: 'One day', validityCount: 1, validityUnit: 'day' }),
      );

      const ended = await client.voucherCampaigns.create(
        discountCampaign({ title: 'Ended', endDate: new Date(Date.now() + 5 * day) }),
      );

      const [a, b] = await Promise.all([
        issueTo(client, short.id, [ann.id]),
        issueTo(client, ended.id, [ann.id]),
      ]);

      return [...a.issued, ...b.issued].toSorted();
    });

    const open = await client.voucherCampaigns.create(discountCampaign({ title: 'Open' }));
    const { issued: fresh } = await issueTo(client, open.id, [ann.id]);

    const old = await client.vouchers.get({ id: expired[0] ?? '' });

    expect(old).toMatchObject({ status: 'new', state: 'expired' });
    expect((await client.vouchers.get({ id: fresh[0] ?? '' })).expiresAt).toBeNull();
    expect(idsOf(await client.vouchers.list({ state: 'expired' }))).toEqual(expired);
    expect(idsOf(await client.vouchers.list({ state: 'new' }))).toEqual(fresh);

    const byBar = await client.vouchers.list({
      filter: listFilter([{ path: 'subject.state', op: 'eq', value: 'expired' }]),
    });

    expect(idsOf(byBar)).toEqual(expired);
  });

  it('closes its own end at the campaign’s finish date of use, as the campaign moves it', async () => {
    const org = 'org-vs2';
    const client = clientAs(org);
    const ann = customerIn(org);
    const finish = new Date(now + 10 * day);

    const campaign = await client.voucherCampaigns.create(
      discountCampaign({ validityCount: 3, validityUnit: 'month', finishDateOfUse: finish }),
    );

    const [id = ''] = (await issueTo(client, campaign.id, [ann.id])).issued;
    const voucher = await client.vouchers.get({ id });

    const threeMonths = new Date(now);

    threeMonths.setUTCMonth(threeMonths.getUTCMonth() + 3);

    expect(near(voucher.endsAt, threeMonths.getTime())).toBe(true);
    expect(voucher.expiresAt).toEqual(finish);

    const sooner = new Date(now + 5 * day);

    await client.voucherCampaigns.update({ id: campaign.id, finishDateOfUse: sooner });

    expect((await client.vouchers.get({ id })).expiresAt).toEqual(sooner);
  });

  it('lists the open vouchers that stop working within some days', async () => {
    const org = 'org-vs3';
    const client = clientAs(org);
    const ann = customerIn(org);

    const campaignFor = (days: number) =>
      client.voucherCampaigns.create(
        discountCampaign({ title: `${days} days`, validityCount: days, validityUnit: 'day' }),
      );

    const [three, twenty] = await Promise.all([campaignFor(3), campaignFor(20)]);

    const [soon = '', cancelled = '', used = ''] = (
      await Promise.all([
        issueTo(client, three.id, [ann.id]),
        issueTo(client, three.id, [ann.id]),
        issueTo(client, three.id, [ann.id]),
      ])
    ).flatMap(({ issued }) => issued);

    const [later = ''] = (await issueTo(client, twenty.id, [ann.id])).issued;

    await atTime(new Date(now - 40 * day), () => issueTo(client, three.id, [ann.id]));
    await client.vouchers.cancel({ id: cancelled, reason: 'Wrong customer' });
    await client.vouchers.markUsed({ id: used, note: 'Paper voucher at the shop' });

    expect(idsOf(await client.vouchers.list({ expiresWithin: 7 }))).toEqual([soon]);
    expect(idsOf(await client.vouchers.list({ expiresWithin: 30 }))).toEqual(
      [soon, later].toSorted(),
    );
  });
});
