import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { ALL_PERMISSIONS, permission } from '#/core.ts';
import { LOYALTY_EVENTS } from '#/loyalty-manifest.ts';
import { startApp } from '#/test/app.ts';
import { clientAs, eventsOf } from '#/test/client.ts';
import { day, discountCampaign, issueTo, now } from '../../vouchers/__tests__/helpers.ts';
import { customersIn, drain, segmentOf, tick, voucherTo } from './helpers.ts';

// Assignments and vouchers: each owner gets one voucher of the campaign, within its owner limit,
// in the name of whoever started the run.

// Core signs each job; here the token `core` stands for a valid signature.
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

afterEach(() => {
  vi.useRealTimers();
});

type Client = ReturnType<typeof clientAs>;

const awardsOf = async (client: Client, assignmentId: string) =>
  (await client.loyaltyAssignments.awards({ assignmentId, limit: 100 })).items;

const awardOf = async (client: Client, assignmentId: string, ownerId: string | undefined) =>
  (await awardsOf(client, assignmentId)).find((award) => award.ownerId === ownerId);

describe('loyalty assignments and vouchers', () => {
  it('gives each owner one voucher of the campaign, however many runs reach them', async () => {
    const org = 'org-avr1';
    const client = clientAs(org);
    const customers = customersIn(org, 2);
    const [ann, bat] = customers;
    const welcome = await client.voucherCampaigns.create(discountCampaign({ title: 'Welcome' }));
    const { id } = await client.loyaltyAssignments.create(voucherTo(welcome.id, customers));

    await client.loyaltyAssignments.activate({ id });
    await drain(app, org);
    await client.loyaltyAssignments.runNow({ id });
    await drain(app, org);

    expect((await client.loyaltyAssignments.runs({ assignmentId: id })).items).toMatchObject([
      { status: 'done', awarded: 0, skipped: 0, failed: 0 },
      { status: 'done', awarded: 2, skipped: 0, failed: 0 },
    ]);

    const { items: given } = await client.vouchers.list({ campaignId: welcome.id });

    expect(given.map(({ ownerId }) => ownerId).toSorted()).toEqual(
      customers.map((customer) => customer.id).toSorted(),
    );

    for (const voucher of given) {
      expect(voucher).toMatchObject({
        ownerType: 'customer',
        state: 'new',
        source: 'assignment',
        sourceId: id,
        createdBy: `user-${org}`,
      });
    }

    const issued = (await eventsOf(org)).filter(
      (event) => event.type === LOYALTY_EVENTS.voucherIssued && event.subjectId === ann?.id,
    );

    expect(issued.map((event) => event.summary)).toEqual(['gave voucher Welcome']);

    // Each award names the voucher it gave, as it is now.
    const annVoucher = given.find((voucher) => voucher.ownerId === ann?.id);
    const batVoucher = given.find((voucher) => voucher.ownerId === bat?.id);

    await client.vouchers.markUsed({ id: annVoucher?.id ?? '', note: 'At the fair' });
    await client.vouchers.remove({ ids: [batVoucher?.id ?? ''] });

    expect(await awardOf(client, id, ann?.id)).toMatchObject({
      status: 'awarded',
      reason: null,
      voucherId: annVoucher?.id,
      voucherState: 'used',
    });
    // A removed voucher leaves its award: the owner got one, which is gone.
    expect(await awardOf(client, id, bat?.id)).toMatchObject({
      status: 'awarded',
      voucherId: batVoucher?.id,
      voucherState: null,
    });
    expect(
      await client.loyaltyAssignments.ownerAwards({
        ownerType: 'customer',
        ownerId: ann?.id ?? '',
      }),
    ).toMatchObject([{ assignmentId: id, reward: 'voucher', voucherState: 'used' }]);

    // Once it has reached owners, it keeps giving the same campaign's vouchers.
    const other = await client.voucherCampaigns.create(discountCampaign({ title: 'Other' }));

    await expect(
      client.loyaltyAssignments.update({ ...voucherTo(other.id, customers), id }),
    ).rejects.toThrow('It has reached owners already');
  });

  it('skips owners at the campaign’s limit with why, and gives them one once they are under it', async () => {
    const org = 'org-avr2';
    const client = clientAs(org);
    const customers = customersIn(org, 2);
    const [ann, bat] = customers;
    const once = await client.voucherCampaigns.create(discountCampaign({ ownerLimit: 1 }));
    const { issued } = await issueTo(client, once.id, [ann?.id ?? '']);
    const { id } = await client.loyaltyAssignments.create(voucherTo(once.id, customers));

    await client.loyaltyAssignments.activate({ id });
    await drain(app, org);

    expect(await awardOf(client, id, ann?.id)).toMatchObject({
      status: 'skipped',
      reason: 'Already got 1 voucher of this campaign',
      voucherId: null,
      voucherState: null,
    });
    expect(await awardOf(client, id, bat?.id)).toMatchObject({ status: 'awarded' });
    expect(await client.loyaltyAssignments.get({ id })).toMatchObject({ awarded: 1, skipped: 1 });

    // A cancelled voucher no longer counts, so the next run gives Ann hers.
    await client.vouchers.cancel({ id: issued[0] ?? '', reason: 'Given by mistake' });
    await client.loyaltyAssignments.runNow({ id });
    await drain(app, org);

    expect(await awardOf(client, id, ann?.id)).toMatchObject({
      status: 'awarded',
      reason: null,
      voucherState: 'new',
    });
    expect(await client.loyaltyAssignments.get({ id })).toMatchObject({ awarded: 2, skipped: 0 });
    expect((await client.vouchers.list({ campaignId: once.id, state: 'new' })).totalCount).toBe(2);
  });

  it('ends a run with why when its campaign stops giving vouchers, and starts no other', async () => {
    const org = 'org-avr3';
    const client = clientAs(org);
    const customers = customersIn(org, 2);
    const spring = await client.voucherCampaigns.create(discountCampaign({ title: 'Spring' }));
    const { id } = await client.loyaltyAssignments.create(voucherTo(spring.id, customers));

    await client.loyaltyAssignments.activate({ id });
    await client.voucherCampaigns.update({ id: spring.id, status: 'draft' });
    await drain(app, org);

    expect((await client.loyaltyAssignments.runs({ assignmentId: id })).items).toMatchObject([
      { status: 'failed', awarded: 0, error: 'Spring is not active' },
    ]);
    await expect(client.loyaltyAssignments.runNow({ id })).rejects.toThrow('Spring is not active');

    const ended = await client.voucherCampaigns.create(
      discountCampaign({ title: 'Winter', endDate: new Date(now - day) }),
    );

    const late = await client.loyaltyAssignments.create(voucherTo(ended.id, customers));

    await expect(client.loyaltyAssignments.activate({ id: late.id })).rejects.toThrow(
      'Winter has ended',
    );
    expect((await client.vouchers.list({})).totalCount).toBe(0);
  });

  it('gives a segment’s newcomers theirs each day, by who started it and then by its maker', async () => {
    const org = 'org-avr4';
    const maker = clientAs(org, ALL_PERMISSIONS, 'maker');
    const [first, second] = customersIn(org, 2);
    const segment = segmentOf(org, first ? [first] : []);
    const start = new Date('2026-12-01T09:00:00Z');

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(start);

    const birthday = await maker.voucherCampaigns.create(discountCampaign());

    const { id } = await maker.loyaltyAssignments.create(
      voucherTo(birthday.id, [], { audience: 'segment', segmentId: segment.id, schedule: 'daily' }),
    );

    await clientAs(org, ALL_PERMISSIONS, 'starter').loyaltyAssignments.activate({ id });
    await drain(app, org);
    segment.ids.push(second?.id ?? '');

    // The next day's run, by the schedule: its maker gives the newcomer's voucher.
    vi.setSystemTime(new Date(start.getTime() + day));
    expect(await tick(app, org)).toBe(204);
    await drain(app, org);

    const { items } = await maker.vouchers.list({ campaignId: birthday.id });

    expect(items.map(({ ownerId, createdBy }) => ({ ownerId, createdBy }))).toEqual([
      { ownerId: second?.id, createdBy: 'maker' },
      { ownerId: first?.id, createdBy: 'starter' },
    ]);
    expect(await maker.loyaltyAssignments.get({ id })).toMatchObject({
      status: 'active',
      awarded: 2,
    });
  });

  it('waits for a campaign that starts later when its run is set for then', async () => {
    const org = 'org-avr6';
    const client = clientAs(org);
    const customers = customersIn(org, 1);
    const start = new Date('2026-12-01T09:00:00Z');
    const hour = 60 * 60 * 1000;

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(start);

    const newYear = await client.voucherCampaigns.create(
      discountCampaign({ title: 'New year', startDate: new Date(start.getTime() + 2 * hour) }),
    );

    // Run as soon as it is active, it would find the campaign not started.
    const atOnce = await client.loyaltyAssignments.create(voucherTo(newYear.id, customers));

    await expect(client.loyaltyAssignments.activate({ id: atOnce.id })).rejects.toThrow(
      'New year has not started yet',
    );

    const { id } = await client.loyaltyAssignments.create(
      voucherTo(newYear.id, customers, { runAt: new Date(start.getTime() + 3 * hour) }),
    );

    expect(await client.loyaltyAssignments.activate({ id })).toMatchObject({
      status: 'active',
      lastRunAt: null,
    });

    vi.setSystemTime(new Date(start.getTime() + 4 * hour));
    expect(await tick(app, org)).toBe(204);
    await drain(app, org);

    expect(await client.loyaltyAssignments.get({ id })).toMatchObject({
      status: 'done',
      awarded: 1,
    });
  });

  it('keeps each organisation to its own, and lets only managers give them', async () => {
    const org = 'org-avr5';
    const client = clientAs(org);
    const customers = customersIn(org, 1);
    const gift = await client.voucherCampaigns.create(discountCampaign());
    const { id } = await client.loyaltyAssignments.create(voucherTo(gift.id, customers));

    await client.loyaltyAssignments.activate({ id });
    await drain(app, org);

    const other = clientAs('org-avr5-other');

    expect(await other.loyaltyAssignments.awards({ assignmentId: id })).toEqual({
      items: [],
      nextCursor: null,
      totalCount: 0,
    });
    expect((await other.vouchers.list({})).items).toEqual([]);
    expect((await client.vouchers.list({ campaignId: gift.id })).totalCount).toBe(1);

    const manage = permission('loyalty_assignment.manage');

    const reader = clientAs(
      org,
      ALL_PERMISSIONS.filter((each) => each !== manage),
      'reader',
    );

    expect(await awardsOf(reader, id)).toMatchObject([{ status: 'awarded' }]);
    await expect(
      reader.loyaltyAssignments.create(voucherTo(gift.id, customers)),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(reader.loyaltyAssignments.runNow({ id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });
});
