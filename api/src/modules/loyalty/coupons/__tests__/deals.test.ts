import { describe, expect, it } from 'vite-plus/test';
import { clientAs } from '#/test/client.ts';
import { addCategory, addProduct } from '#/test/fake-core.ts';
import { couponOf, day, dealWith, now, staticCoupon } from './helpers.ts';

describe('coupons on deals', () => {
  it('takes the discount off the lines, restates it as they change, and redeems it when won', async () => {
    const orgId = 'org-cd1';
    const client = clientAs(orgId);
    await staticCoupon(client, 'TEN');
    const { deal, won, tea } = await dealWith(client, orgId);

    expect(await client.coupons.setOnDeal({ dealId: deal.id, code: 'TEN' })).toEqual({
      code: 'TEN',
      title: 'Spring',
      kind: 'percent',
      value: 10,
    });

    expect((await client.deals.get({ id: deal.id })).totalAmount).toBe(18_000);

    // The member's own 5% stays the member's, beside the coupon's 10%.
    const [line] = (await client.deals.get({ id: deal.id })).lines;

    expect(line).toMatchObject({ discountPercent: 0, manualDiscount: 0, couponDiscount: 2_000 });

    await client.dealLines.update({
      id: line?.id ?? '',
      line: { productId: tea.id, quantity: 4, discountPercent: 5 },
    });

    const restated = await client.deals.get({ id: deal.id });

    expect(restated.lines[0]).toMatchObject({
      discountPercent: 5,
      manualDiscount: 2_000,
      couponDiscount: 4_000,
      discount: 6_000,
    });
    expect(restated.totalAmount).toBe(34_000);

    await client.deals.move({ id: deal.id, stageId: won });

    expect(await client.coupons.ofDeal({ dealId: deal.id })).toMatchObject({
      code: 'TEN',
      redeemed: true,
    });
    expect(await couponOf(client, 'TEN')).toMatchObject({ usageCount: 1, status: 'done' });

    // Won and used: it stays, and saving the deal again uses nothing more.
    await expect(client.coupons.setOnDeal({ dealId: deal.id, code: null })).rejects.toThrow(
      'The deal used coupon TEN when it was won',
    );
    await client.dealLines.add({ dealId: deal.id, lines: [{ productId: tea.id, quantity: 1 }] });
    expect((await client.deals.get({ id: deal.id })).totalAmount).toBe(34_000 + 9_000);
    expect(await couponOf(client, 'TEN')).toMatchObject({ usageCount: 1 });
  });

  it('stacks on a pricing plan without wiping its discount', async () => {
    const orgId = 'org-cd-pricing';
    const client = clientAs(orgId);
    await staticCoupon(client, 'TEN');
    const { deal, tea } = await dealWith(client, orgId);

    await client.pricing.create({
      name: 'Ten off',
      type: 'percentage',
      value: 10,
      productIds: [tea.id],
    });
    await client.dealLines.update({
      id: (await client.deals.get({ id: deal.id })).lines[0]?.id ?? '',
      line: { productId: tea.id, quantity: 2 },
    });
    expect((await client.deals.get({ id: deal.id })).totalAmount).toBe(18_000);

    await client.coupons.setOnDeal({ dealId: deal.id, code: 'TEN' });
    expect((await client.deals.get({ id: deal.id })).lines[0]).toMatchObject({
      pricingDiscount: 2_000,
      couponDiscount: 2_000,
      discountPercent: 0,
      discount: 4_000,
      amount: 16_000,
    });

    await client.dealLines.update({
      id: (await client.deals.get({ id: deal.id })).lines[0]?.id ?? '',
      line: { productId: tea.id, quantity: 3 },
    });
    expect((await client.deals.get({ id: deal.id })).lines[0]).toMatchObject({
      pricingDiscount: 3_000,
      couponDiscount: 3_000,
      discount: 6_000,
      amount: 24_000,
    });

    await client.coupons.setOnDeal({ dealId: deal.id, code: null });
    expect((await client.deals.get({ id: deal.id })).lines[0]).toMatchObject({
      couponDiscount: 0,
      discount: 3_000,
      amount: 27_000,
    });
  });

  it('spreads an amount over the covered lines and leaves other products alone', async () => {
    const orgId = 'org-cd2';
    const client = clientAs(orgId);
    const drinks = await addCategory(orgId, 'Drinks');
    const juice = await addCategory(orgId, 'Juice', drinks.id);
    const cola = await addProduct(orgId, { name: 'Cola', price: 5_000, categoryId: juice.id });
    const { deal } = await dealWith(client, orgId);

    await client.dealLines.add({ dealId: deal.id, lines: [{ productId: cola.id, quantity: 2 }] });
    await staticCoupon(client, 'COLA', {
      kind: 'amount',
      value: 2_500,
      restrictions: { categoryIds: [drinks.id] },
    });

    await client.coupons.setOnDeal({ dealId: deal.id, code: 'COLA' });

    const saved = await client.deals.get({ id: deal.id });

    expect(saved.lines.map(({ name, couponDiscount }) => ({ name, couponDiscount }))).toEqual([
      { name: 'Tea', couponDiscount: 0 },
      { name: 'Cola', couponDiscount: 2_500 },
    ]);
    expect(saved.totalAmount).toBe(20_000 + 7_500);

    // A copy starts without the coupon, and so without its discount.
    const copy = await client.deals.copy({ id: deal.id });

    expect((await client.deals.get({ id: copy.id })).totalAmount).toBe(30_000);

    // Taken off: the lines go back to their own discount.
    expect(await client.coupons.setOnDeal({ dealId: deal.id, code: null })).toBeNull();
    expect((await client.deals.get({ id: deal.id })).totalAmount).toBe(30_000);
    expect(await client.coupons.ofDeal({ dealId: deal.id })).toBeNull();
  });

  it('refuses a code outside its limits, dates, spend or status', async () => {
    const orgId = 'org-cd3';
    const client = clientAs(orgId);
    const { deal } = await dealWith(client, orgId);
    const apply = (code: string) => client.coupons.setOnDeal({ dealId: deal.id, code });

    await staticCoupon(client, 'OLD', {
      startDate: new Date(now - 10 * day),
      endDate: new Date(now - 5 * day),
    });
    await staticCoupon(client, 'SOON', {
      startDate: new Date(now + day),
      endDate: new Date(now + 2 * day),
    });
    await staticCoupon(client, 'DRAFT', { status: 'draft' });
    await staticCoupon(client, 'BIG', { restrictions: { minimumSpend: 50_000 } });

    await expect(apply('NOPE')).rejects.toThrow('Invalid coupon code');
    await expect(apply('OLD')).rejects.toThrow('The campaign has ended');
    await expect(apply('SOON')).rejects.toThrow('The campaign has not started yet');
    await expect(apply('DRAFT')).rejects.toThrow('Campaign is not active');
    await expect(apply('BIG')).rejects.toThrow(
      'This coupon requires a minimum spend of MNT\u00a0500.00',
    );

    expect(await client.coupons.ofDeal({ dealId: deal.id })).toBeNull();
    expect((await client.deals.get({ id: deal.id })).totalAmount).toBe(20_000);
  });

  it('counts uses across deals and limits each customer', async () => {
    const orgId = 'org-cd4';
    const client = clientAs(orgId);
    await staticCoupon(client, 'TWICE', { usageLimit: 3, perUser: 1 });

    const first = await dealWith(client, orgId, 'Bold');
    await client.coupons.setOnDeal({ dealId: first.deal.id, code: 'TWICE' });
    await client.deals.move({ id: first.deal.id, stageId: first.won });

    // The same customer on another deal has used theirs.
    const again = await client.deals.create({
      stageId: first.open,
      name: 'Again',
      customerId: first.customer.id,
      lines: [{ productId: first.tea.id, quantity: 1 }],
    });

    await expect(client.coupons.setOnDeal({ dealId: again.id, code: 'TWICE' })).rejects.toThrow(
      'Coupon code has already been used and cannot be reused',
    );

    // Another customer may; a deal another member can't see is not found.
    const other = await dealWith(client, orgId, 'Dorj');
    await client.coupons.setOnDeal({ dealId: other.deal.id, code: 'TWICE' });
    await client.deals.move({ id: other.deal.id, stageId: other.won });

    expect(await couponOf(client, 'TWICE')).toMatchObject({ usageCount: 2, status: 'in_use' });
    await expect(
      clientAs('org-cd4-other').coupons.setOnDeal({ dealId: other.deal.id, code: 'TWICE' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('refuses winning a deal whose coupon was used up meanwhile', async () => {
    const orgId = 'org-cd5';
    const client = clientAs(orgId);
    await staticCoupon(client, 'LAST');

    const first = await dealWith(client, orgId, 'Bold');
    const second = await dealWith(client, orgId, 'Dorj');

    await client.coupons.setOnDeal({ dealId: first.deal.id, code: 'LAST' });
    await client.coupons.setOnDeal({ dealId: second.deal.id, code: 'LAST' });
    await client.deals.move({ id: first.deal.id, stageId: first.won });

    await expect(client.deals.move({ id: second.deal.id, stageId: second.won })).rejects.toThrow(
      'Coupon code usage limit reached',
    );
    expect(await couponOf(client, 'LAST')).toMatchObject({ usageCount: 1, status: 'done' });
  });
});
