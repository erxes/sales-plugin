import { describe, expect, it } from 'vite-plus/test';
import { permission } from '#/core.ts';
import { clientAs, listFilter } from '#/test/client.ts';
import { addCompany } from '#/test/fake-core.ts';
import { bonusCampaign, customerIn, discountCampaign, issueTo } from './helpers.ts';

/** Three customers' and a company's vouchers of a discount and a bonus campaign. */
const given = async (org: string) => {
  const client = clientAs(org);
  const [ann, bat] = [customerIn(org, 'Ann'), customerIn(org, 'Bat')];
  const mono = addCompany(org, 'Mono');
  const birthday = await client.voucherCampaigns.create(discountCampaign());
  const coffee = await client.voucherCampaigns.create(bonusCampaign());
  const discounts = await issueTo(client, birthday.id, [ann.id, bat.id]);
  const bonus = await issueTo(client, coffee.id, [ann.id]);

  const company = await client.vouchers.issue({
    campaignId: birthday.id,
    ownerType: 'company',
    ownerIds: [mono.id],
  });

  return { client, ann, bat, mono, birthday, coffee, discounts, bonus, company };
};

const idsOf = (page: { items: { id: string }[] }) => page.items.map((item) => item.id).toSorted();

describe('finding vouchers', () => {
  it('filters by campaign, owner, type and the filter bar', async () => {
    const { client, ann, birthday, coffee, bonus, company } = await given('org-vl1');

    expect((await client.vouchers.list({ campaignId: birthday.id })).totalCount).toBe(3);
    expect(idsOf(await client.vouchers.list({ campaignId: coffee.id }))).toEqual(bonus.issued);
    expect(idsOf(await client.vouchers.list({ voucherType: 'bonus' }))).toEqual(bonus.issued);

    const ofAnn = await client.vouchers.list({ ownerType: 'customer', ownerId: ann.id });

    expect(ofAnn.totalCount).toBe(2);
    expect(ofAnn.items.every((item) => item.ownerId === ann.id)).toBe(true);
    expect(ofAnn.items.map((item) => item.voucherType).toSorted()).toEqual(['bonus', 'discount']);

    const companies = await client.vouchers.list({
      filter: listFilter([{ path: 'subject.ownerType', op: 'eq', value: 'company' }]),
    });

    expect(idsOf(companies)).toEqual(company.issued);
    await expect(
      client.vouchers.list({ filter: listFilter([{ path: 'subject.nope', op: 'eq', value: 1 }]) }),
    ).rejects.toMatchObject({ code: 'INVALID_FILTER' });
  });

  it('searches owners as core finds them, and campaign titles, in the list and its export', async () => {
    const { client, ann, discounts, bonus, company } = await given('org-vl5');
    const ofAnn = await client.vouchers.list({ search: 'ann' });

    expect(ofAnn.totalCount).toBe(2);
    expect(ofAnn.items.every((item) => item.ownerId === ann.id)).toBe(true);
    expect(idsOf(await client.vouchers.list({ search: 'Mono' }))).toEqual(company.issued);
    expect(idsOf(await client.vouchers.list({ search: 'coffee' }))).toEqual(bonus.issued);
    expect((await client.vouchers.list({ search: 'Mono', ownerType: 'customer' })).items).toEqual(
      [],
    );
    expect((await client.vouchers.list({ search: 'nobody' })).totalCount).toBe(0);

    const exported = await client.vouchers.export({ search: 'Birthday' });

    expect(exported.items.map((item) => item.id).toSorted()).toEqual(
      [...discounts.issued, ...company.issued].toSorted(),
    );
  });

  it('pages newest first and exports the same pages', async () => {
    const { client } = await given('org-vl2');
    const first = await client.vouchers.list({ limit: 3 });

    expect(first.items).toHaveLength(3);
    expect(first.totalCount).toBe(4);
    expect(first.nextCursor).not.toBeNull();

    const second = await client.vouchers.list({ limit: 3, cursor: first.nextCursor ?? '' });

    expect(second).toMatchObject({ nextCursor: null, totalCount: 4 });
    expect(new Set([...idsOf(first), ...idsOf(second)]).size).toBe(4);

    const times = [...first.items, ...second.items].map((item) => item.createdAt.getTime());

    expect(times).toEqual(times.toSorted((a, b) => b - a));

    const exported = await client.vouchers.export({ limit: 3 });

    expect(exported.items.map((item) => item.id)).toEqual(first.items.map((item) => item.id));
    expect(exported.nextCursor).toBe(first.nextCursor);
    expect(exported.items.map((item) => item.state)).toEqual(['new', 'new', 'new']);
    expect(['Birthday', 'Free coffee']).toContain(exported.items[0]?.campaignTitle);
  });

  it('keeps each organisation to its own vouchers', async () => {
    const { discounts } = await given('org-vl3');
    const other = clientAs('org-vl3-other');
    const [id = ''] = discounts.issued;

    expect((await other.vouchers.list({})).totalCount).toBe(0);
    await expect(other.vouchers.get({ id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(other.vouchers.cancel({ id, reason: 'Not ours' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await other.vouchers.remove({ ids: [id] })).toEqual({ removed: [], kept: [] });
  });

  it('refuses members without the voucher permissions', async () => {
    const { birthday, ann, discounts } = await given('org-vl4');
    const viewer = clientAs('org-vl4', [permission('voucher.view')]);
    const stranger = clientAs('org-vl4', []);
    const [id = ''] = discounts.issued;
    const forbidden = { code: 'FORBIDDEN' };

    expect((await viewer.vouchers.list({})).totalCount).toBe(4);
    await expect(issueTo(viewer, birthday.id, [ann.id])).rejects.toMatchObject(forbidden);
    await expect(viewer.vouchers.cancel({ id, reason: 'No' })).rejects.toMatchObject(forbidden);
    await expect(viewer.vouchers.markUsed({ id, note: 'No' })).rejects.toMatchObject(forbidden);
    await expect(viewer.vouchers.extend({ id, endsAt: new Date() })).rejects.toMatchObject(
      forbidden,
    );
    await expect(viewer.vouchers.remove({ ids: [id] })).rejects.toMatchObject(forbidden);
    await expect(viewer.vouchers.export({})).rejects.toMatchObject(forbidden);
    await expect(
      viewer.vouchers.buy({ campaignId: birthday.id, ownerType: 'customer', ownerId: ann.id }),
    ).rejects.toMatchObject(forbidden);
    await expect(stranger.vouchers.list({})).rejects.toMatchObject(forbidden);
    await expect(stranger.vouchers.get({ id })).rejects.toMatchObject(forbidden);
  });
});
