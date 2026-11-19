import { describe, expect, it } from 'vite-plus/test';
import { permission } from '#/core.ts';
import { auditOf, clientAs, listFilter } from '#/test/client.ts';
import { campaign, couponOf, day, now, staticCoupon } from './helpers.ts';

describe('coupon campaigns', () => {
  it('makes codes by the rule, never repeating one, and refuses a rule that makes none', async () => {
    const client = clientAs('org-cp1');

    const generated = await client.couponCampaigns.create(
      campaign({
        codeRule: { size: 20, pattern: '##-##', charSet: ['0-9'], prefix: 'sp', usageLimit: 3 },
      }),
    );

    expect(await client.coupons.generate({ campaignId: generated.id })).toEqual({ created: 20 });

    const { items, totalCount } = await client.coupons.list({ campaignId: generated.id });

    expect(totalCount).toBe(20);
    expect(new Set(items.map((item) => item.code)).size).toBe(20);
    expect(items.every((item) => /^SP\d{2}-\d{2}$/.test(item.code))).toBe(true);
    expect(items[0]).toMatchObject({ usageLimit: 3, usageCount: 0, status: 'new' });
    expect(items[0]?.campaignTitle).toBe('Spring');

    await expect(
      client.couponCampaigns.create(campaign({ codeRule: { pattern: 'AB##', charSet: ['0-9'] } })),
    ).rejects.toThrow("Invalid pattern 'AB##'");

    await expect(
      client.couponCampaigns.create(campaign({ endDate: new Date(now - 2 * day) })),
    ).rejects.toThrow('The end date must be after the start date');

    await expect(client.couponCampaigns.create(campaign({ value: 120 }))).rejects.toThrow(
      'at most 100%',
    );

    // A static code is one code; making it again would repeat it.
    const fixed = await staticCoupon(client, 'spring 24');

    expect(await couponOf(client, 'SPRING24')).toMatchObject({ code: 'SPRING24' });
    await expect(client.coupons.generate({ campaignId: fixed.id })).rejects.toThrow(
      'The code SPRING24 exists already',
    );

    expect(await auditOf('org-cp1')).toContain('sales.coupon.generated');
  });

  it('deletes a campaign without codes and puts one with codes in the trash', async () => {
    const client = clientAs('org-cp2');
    const empty = await client.couponCampaigns.create(campaign({ title: 'Empty' }));
    const used = await staticCoupon(client, 'KEEP');

    expect(await client.couponCampaigns.remove({ ids: [empty.id, used.id] })).toEqual({
      removed: [empty.id],
      trashed: [used.id],
    });

    const { items } = await client.couponCampaigns.list({});

    expect(items.map(({ id, status }) => ({ id, status }))).toEqual([
      { id: used.id, status: 'trash' },
    ]);
  });

  it('filters coupons by the filter bar and keeps each organisation to its own', async () => {
    const client = clientAs('org-cp3');
    await staticCoupon(client, 'ONE');
    await staticCoupon(client, 'TWO', { usageLimit: 5 });

    const { items } = await client.coupons.list({
      filter: listFilter([{ path: 'subject.usageLimit', op: 'gt', value: 1 }]),
    });

    expect(items.map((item) => item.code)).toEqual(['TWO']);
    expect((await clientAs('org-cp3-other').coupons.list({})).totalCount).toBe(0);
    expect((await clientAs('org-cp3-other').couponCampaigns.list({})).items).toEqual([]);
  });

  it('refuses members without the coupon permissions', async () => {
    const viewer = clientAs('org-cp4', [permission('coupon.view')]);

    await expect(viewer.couponCampaigns.create(campaign())).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(viewer.coupons.export({})).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await viewer.coupons.list({})).items).toEqual([]);
  });
});
