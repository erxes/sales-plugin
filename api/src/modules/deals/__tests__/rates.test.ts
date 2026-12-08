import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { permission } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { dealRates } from '#/db/schema/rates.ts';
import { clientAs, eventsOf, pipelineWith } from '#/test/client.ts';
import { addRate, today } from '#/test/fake-rates.ts';

// A deal in MNT selling in USD at 1 USD = ₮3,450.50: $100.00 (10_000) is ₮345,050.00 (34_505_000).

/** A pipeline with an online type and a Won stage, and a deal of $200.00 of advice and ₮5,000. */
const setUp = async (orgId: string) => {
  const client = clientAs(orgId);
  const { pipeline, stages } = await pipelineWith(client, ['Open', 'Won']);
  const [open = '', won = ''] = stages.map((stage) => stage.id);

  await client.pipelines.update({
    id: pipeline.id,
    name: pipeline.name,
    stages: stages.map(({ id, name, probability }) => ({ id, name, probability })),
    paymentTypes: [
      { type: 'card', title: 'Card' },
      { type: 'qpay', title: 'QPay', online: true },
    ],
  });

  addRate(orgId, 'USD', 3450.5, { date: '2020-01-01' });

  const deal = await client.deals.create({
    stageId: open,
    name: 'Order',
    lines: [
      { name: 'Advice', currency: 'USD', quantity: 2, unitPrice: 10_000 },
      { name: 'Delivery', quantity: 1, unitPrice: 500_000 },
    ],
  });

  return { client, deal, won };
};

describe('deal exchange rates', () => {
  it('counts a line in another currency at the rate the deal took when it came', async () => {
    const { client, deal } = await setUp('org-rate1');

    expect(deal.totalAmount).toBe(69_010_000 + 500_000);

    const saved = await client.deals.get({ id: deal.id });

    expect(saved.rates).toMatchObject([
      { currency: 'USD', rate: 3450.5, rateDate: '2020-01-01', baseCurrency: 'MNT' },
    ]);
    expect(
      saved.lines.map(({ currency, amount, baseAmount }) => [currency, amount, baseAmount]),
    ).toEqual([
      ['USD', 20_000, 69_010_000],
      ['MNT', 500_000, 500_000],
    ]);
  });

  it('keeps the rate for later lines and discounts until a member takes today’s', async () => {
    const org = 'org-rate2';
    const { client, deal } = await setUp(org);

    // Core's newer rate waits: the deal's lines in USD stay at the one it holds.
    addRate(org, 'USD', 3600, { date: today() });
    await client.dealLines.add({
      dealId: deal.id,
      lines: [{ name: 'Report', currency: 'USD', quantity: 1, unitPrice: 5_000 }],
    });
    await client.dealLines.adjust({ dealId: deal.id, currency: 'USD', discountPercent: 10 });

    const kept = await client.deals.get({ id: deal.id });

    expect(kept.rates).toMatchObject([{ currency: 'USD', rate: 3450.5 }]);
    expect(kept.totalAmount).toBe(62_109_000 + 15_527_250 + 500_000);

    expect(await client.dealRates.refresh({ dealId: deal.id })).toMatchObject([
      { currency: 'USD', rate: 3600, rateDate: today(), baseCurrency: 'MNT' },
    ]);
    expect((await client.deals.get({ id: deal.id })).totalAmount).toBe(
      64_800_000 + 16_200_000 + 500_000,
    );

    const told = (await eventsOf(org)).filter((event) => event.payload.field === 'rates');

    expect(told).toMatchObject([
      {
        type: 'sales.deal.changed',
        entityId: deal.id,
        summary: `Took today's exchange rates on Order: 1 USD = 3600 MNT (${today()})`,
      },
    ]);
  });

  it('takes today’s rate only for a member who may change prices, while the deal is open', async () => {
    const org = 'org-rate3';
    const { client, deal, won } = await setUp(org);

    const seller = clientAs(org, [permission('deal.view'), permission('deal.manage')]);

    await expect(seller.dealRates.refresh({ dealId: deal.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(
      clientAs('org-rate3-other').dealRates.refresh({ dealId: deal.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await client.deals.move({ id: deal.id, stageId: won });
    await expect(client.dealRates.refresh({ dealId: deal.id })).rejects.toThrow(
      'The deal is won: it keeps the exchange rates it was sold at',
    );
  });

  it('refuses a currency without a rate on or before today, naming it and where to add one', async () => {
    const org = 'org-rate4';
    const { client, deal } = await setUp(org);
    const refusal = `No EUR rate against MNT on or before ${today()}: add one in Settings › Exchange rates`;

    const addEuro = () =>
      client.dealLines.add({
        dealId: deal.id,
        lines: [{ name: 'Parts', currency: 'EUR', quantity: 1, unitPrice: 1_000 }],
      });

    await expect(addEuro()).rejects.toThrow(refusal);

    // A rate from tomorrow, or against another currency, is none either.
    addRate(org, 'EUR', 3900, { date: '2999-01-01' });
    addRate(org, 'EUR', 1.1, { mainCurrency: 'USD' });
    await expect(addEuro()).rejects.toThrow(refusal);
    await expect(
      client.deals.update({
        id: deal.id,
        foreignPayments: [{ type: 'card', currency: 'EUR', amount: 1_000 }],
      }),
    ).rejects.toThrow(refusal);

    expect((await client.deals.get({ id: deal.id })).lines).toHaveLength(2);
  });

  it('takes the inverse of a rate core holds the other way round', async () => {
    const org = 'org-rate-inverse';
    const { client, deal } = await setUp(org);

    // Only "1 MNT is worth 0.00025 EUR" in core: a EUR line takes 1 EUR = ₮4,000.
    addRate(org, 'MNT', 0.000_25, { mainCurrency: 'EUR' });

    await client.dealLines.add({
      dealId: deal.id,
      lines: [{ name: 'Parts', currency: 'EUR', quantity: 1, unitPrice: 1_000 }],
    });

    const { rates } = await client.deals.get({ id: deal.id });

    expect(rates.find((rate) => rate.currency === 'EUR')).toMatchObject({
      rate: 4000,
      rateDate: '2000-01-01',
      baseCurrency: 'MNT',
    });
  });

  it('counts a payment in another currency at the deal’s rate, invoices only what is left', async () => {
    const { client, deal } = await setUp('org-rate5');

    // $100.00 paid by card is ₮345,050.00 of the ₮695,100.00 the deal comes to.
    await client.deals.update({
      id: deal.id,
      foreignPayments: [{ type: 'card', currency: 'USD', amount: 10_000 }],
    });

    const left = 69_510_000 - 34_505_000;

    await expect(
      client.dealInvoices.create({ dealId: deal.id, paymentType: 'qpay', amount: left + 1 }),
    ).rejects.toThrow('The invoice asks for more than the deal has left to pay');
    await expect(
      client.dealInvoices.create({ dealId: deal.id, paymentType: 'qpay', amount: left }),
    ).resolves.toMatchObject({ amount: left, currency: 'MNT' });
  });

  it('keeps the original’s rates on a copy', async () => {
    const org = 'org-rate6';
    const { client, deal } = await setUp(org);

    addRate(org, 'USD', 3600, { date: today() });

    const copy = await client.deals.copy({ id: deal.id });

    expect(copy.totalAmount).toBe(deal.totalAmount);
    expect((await client.deals.get({ id: copy.id })).rates).toMatchObject([
      { currency: 'USD', rate: 3450.5, rateDate: '2020-01-01' },
    ]);
  });

  it('leaves a line out of the totals while the deal holds no rate for it', async () => {
    const org = 'org-rate7';
    const { client, deal } = await setUp(org);

    // As a deal from before rates: its USD line has no rate yet.
    await withOrg(org, (tx) => tx.delete(dealRates).where(eq(dealRates.dealId, deal.id)));
    await client.dealLines.adjust({ dealId: deal.id, currency: 'MNT', taxPercent: 10 });

    const before = await client.deals.get({ id: deal.id });

    expect(before.lines.map((line) => line.baseAmount)).toEqual([null, 550_000]);
    expect(before.totalAmount).toBe(550_000);

    await client.dealRates.refresh({ dealId: deal.id });
    expect((await client.deals.get({ id: deal.id })).totalAmount).toBe(69_010_000 + 550_000);
  });
});
