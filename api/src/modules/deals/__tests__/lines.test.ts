import { describe, expect, it } from 'vite-plus/test';
import { ALL_PERMISSIONS, permission } from '#/core.ts';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { addRate } from '#/test/fake-rates.ts';

const setUp = async (orgId: string) => {
  const client = clientAs(orgId);
  const { stages } = await pipelineWith(client, ['Open']);
  const phone = await addProduct(orgId, { name: 'Phone', price: 100_000, unit: 'pcs' });
  const deal = await client.deals.create({ stageId: stages[0]?.id ?? '', name: 'Order' });

  return { client, phone, deal };
};

const money = (
  lines: { manualDiscount: number; discount: number; tax: number; amount: number }[],
) =>
  lines.map(({ manualDiscount, discount, tax, amount }) => ({
    manualDiscount,
    discount,
    tax,
    amount,
  }));

describe('deal lines', () => {
  it('takes the member’s discount as a percent or an amount, adds tax and totals the used lines', async () => {
    const { client, phone, deal } = await setUp('org-ln1');

    const lines = await client.dealLines.add({
      dealId: deal.id,
      lines: [
        { productId: phone.id, quantity: 2, discountPercent: 10, taxPercent: 10 },
        { productId: phone.id, quantity: 1, manualDiscount: 5_000 },
        { name: 'Install', quantity: 1, unitPrice: 30_000, used: false },
      ],
    });

    expect(lines).toMatchObject([
      { currency: 'MNT', unit: 'pcs', discountPercent: 10 },
      { currency: 'MNT', discountPercent: 0 },
      { currency: 'MNT', name: 'Install', used: false },
    ]);
    expect(money(lines)).toEqual([
      { manualDiscount: 20_000, discount: 20_000, tax: 18_000, amount: 198_000 },
      { manualDiscount: 5_000, discount: 5_000, tax: 0, amount: 95_000 },
      { manualDiscount: 0, discount: 0, tax: 0, amount: 30_000 },
    ]);
    expect(await client.deals.get({ id: deal.id })).toMatchObject({
      totalAmount: 293_000,
      unusedAmount: 30_000,
    });

    // A percent follows the quantity; an amount stays what the member took off.
    const [percent, amount, install] = lines;

    await client.dealLines.update({
      id: percent?.id ?? '',
      line: { productId: phone.id, quantity: 3, discountPercent: 10, taxPercent: 10 },
    });
    await client.dealLines.update({
      id: amount?.id ?? '',
      line: { productId: phone.id, quantity: 2, manualDiscount: 5_000 },
    });
    // Ticked used, the service counts in the total.
    await client.dealLines.update({
      id: install?.id ?? '',
      line: { name: 'Install', quantity: 1, unitPrice: 30_000, used: true },
    });

    const saved = await client.deals.get({ id: deal.id });

    expect(money(saved.lines)).toEqual([
      { manualDiscount: 30_000, discount: 30_000, tax: 27_000, amount: 297_000 },
      { manualDiscount: 5_000, discount: 5_000, tax: 0, amount: 195_000 },
      { manualDiscount: 0, discount: 0, tax: 0, amount: 30_000 },
    ]);
    expect(saved).toMatchObject({ totalAmount: 522_000, unusedAmount: 0 });
  });

  it('counts a line in another currency at the deal’s rate, and in the deal’s at its own price', async () => {
    const orgId = 'org-ln2';
    const { client, deal } = await setUp(orgId);
    const lens = await addProduct(orgId, { name: 'Lens', price: 50_000, currency: 'USD' });

    addRate(orgId, 'USD', 3450);

    const lines = await client.dealLines.add({
      dealId: deal.id,
      lines: [
        { productId: lens.id, quantity: 2 },
        { name: 'Cleaning', quantity: 1, unitPrice: 10_000 },
      ],
    });

    // $1,000.00 at ₮3,450 is ₮3,450,000.00.
    expect(lines).toMatchObject([
      {
        name: 'Lens',
        currency: 'USD',
        unitPrice: 50_000,
        amount: 100_000,
        baseAmount: 345_000_000,
      },
      { name: 'Cleaning', currency: 'MNT', amount: 10_000, baseAmount: 10_000 },
    ]);
    expect((await client.deals.get({ id: deal.id })).totalAmount).toBe(345_010_000);

    // In the deal's currency the lens needs a price in it.
    await expect(
      client.dealLines.add({
        dealId: deal.id,
        lines: [{ productId: lens.id, quantity: 1, currency: 'MNT' }],
      }),
    ).rejects.toThrow('Lens is priced in USD: enter its price in MNT');

    await client.dealLines.update({
      id: lines[0]?.id ?? '',
      line: { productId: lens.id, quantity: 2, currency: 'MNT', unitPrice: 1_700_000 },
    });

    expect((await client.deals.get({ id: deal.id })).totalAmount).toBe(3_410_000);
  });

  it('sells at another price only with deal.change_prices, and removes lines only with deal.remove_products', async () => {
    const orgId = 'org-ln3';
    const { client, phone, deal } = await setUp(orgId);

    const seller = clientAs(
      orgId,
      ALL_PERMISSIONS.filter(
        (granted) =>
          granted !== permission('deal.change_prices') &&
          granted !== permission('deal.remove_products'),
      ),
    );

    await expect(
      seller.dealLines.add({
        dealId: deal.id,
        lines: [{ productId: phone.id, quantity: 1, unitPrice: 90_000 }],
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    // The product's own price, and a discount off it, are any seller's.
    const [line] = await seller.dealLines.add({
      dealId: deal.id,
      lines: [{ productId: phone.id, quantity: 1, unitPrice: 100_000 }],
    });

    const id = line?.id ?? '';

    await seller.dealLines.update({
      id,
      line: { productId: phone.id, quantity: 1, manualDiscount: 10_000 },
    });
    await expect(
      seller.dealLines.update({
        id,
        line: { productId: phone.id, quantity: 1, unitPrice: 120_000 },
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    // Once a member who may has set it, the seller keeps that price as they change the line.
    await client.dealLines.update({
      id,
      line: { productId: phone.id, quantity: 1, unitPrice: 120_000 },
    });
    await seller.dealLines.update({
      id,
      line: { productId: phone.id, quantity: 2, unitPrice: 120_000 },
    });
    await expect(seller.dealLines.applyVat({ dealId: deal.id, percent: 10 })).rejects.toMatchObject(
      { code: 'FORBIDDEN' },
    );
    await expect(seller.dealLines.remove({ dealId: deal.id, ids: [id] })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });

    const all = await client.dealLines.add({
      dealId: deal.id,
      lines: [
        { productId: phone.id, quantity: 1 },
        { name: 'Bag', quantity: 1, unitPrice: 5_000 },
      ],
    });

    const added = all.slice(1).map((each) => each.id);
    const { removed } = await client.dealLines.remove({ dealId: deal.id, ids: added });

    expect(removed.toSorted()).toEqual(added.toSorted());

    const left = await client.deals.get({ id: deal.id });

    expect(left.lines.map((kept) => kept.id)).toEqual([id]);
    expect(left.totalAmount).toBe(240_000);
  });

  it('sets the footer’s discount and tax on a currency’s used lines, and takes VAT out of prices', async () => {
    const { client, phone, deal } = await setUp('org-ln4');

    await client.dealLines.add({
      dealId: deal.id,
      lines: [
        { productId: phone.id, quantity: 1 },
        { name: 'Case', quantity: 1, unitPrice: 50_000 },
        { name: 'Later', quantity: 1, unitPrice: 30_000, used: false },
      ],
    });

    // One amount, spread by each line's gross.
    const spread = await client.dealLines.adjust({
      dealId: deal.id,
      currency: 'MNT',
      discountAmount: 15_000,
    });

    expect(spread.map((line) => line.manualDiscount)).toEqual([10_000, 5_000, 0]);

    const percent = await client.dealLines.adjust({
      dealId: deal.id,
      currency: 'MNT',
      discountPercent: 10,
      taxPercent: 10,
    });

    expect(money(percent)).toEqual([
      { manualDiscount: 10_000, discount: 10_000, tax: 9_000, amount: 99_000 },
      { manualDiscount: 5_000, discount: 5_000, tax: 4_500, amount: 49_500 },
      { manualDiscount: 0, discount: 0, tax: 0, amount: 30_000 },
    ]);

    // Prices that had 10% VAT in lose it; the discount and tax follow the new price.
    const vat = await client.dealLines.applyVat({ dealId: deal.id, percent: 10 });

    expect(vat.map(({ unitPrice, vatApplied }) => ({ unitPrice, vatApplied }))).toEqual([
      { unitPrice: 90_909, vatApplied: true },
      { unitPrice: 45_455, vatApplied: true },
      { unitPrice: 27_273, vatApplied: true },
    ]);
    expect(money(vat)).toEqual([
      { manualDiscount: 9_091, discount: 9_091, tax: 8_182, amount: 90_000 },
      { manualDiscount: 4_546, discount: 4_546, tax: 4_091, amount: 45_000 },
      { manualDiscount: 0, discount: 0, tax: 0, amount: 27_273 },
    ]);

    // Applying it again takes nothing more off.
    await client.dealLines.applyVat({ dealId: deal.id, percent: 10 });

    expect(await client.deals.get({ id: deal.id })).toMatchObject({
      totalAmount: 135_000,
      unusedAmount: 27_273,
    });
  });

  it('assigns a line’s member to the deal, and keeps them there while the line has them', async () => {
    const { client, phone, deal } = await setUp('org-ln5');

    await client.dealLines.add({
      dealId: deal.id,
      lines: [{ productId: phone.id, quantity: 1, assignedUserId: 'ann' }],
    });

    expect((await client.deals.get({ id: deal.id })).assignedUserIds).toEqual(['ann']);
    await expect(client.deals.update({ id: deal.id, assignedUserIds: [] })).rejects.toThrow(
      'A member assigned to a product on the deal stays assigned to the deal',
    );
  });
});
