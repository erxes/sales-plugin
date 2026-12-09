import { describe, expect, it } from 'vite-plus/test';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { addCustomer, addProduct } from '#/test/fake-core.ts';
import { addRate } from '#/test/fake-rates.ts';
import { campaignIn, dealIn } from '#/modules/loyalty/scores/__tests__/helpers.ts';

/** A pipeline whose payment types each set a rule, and a deal of one phone (100_000) in it. */
const setUp = async (orgId: string) => {
  const client = clientAs(orgId);
  const { pipeline, stages } = await pipelineWith(client, ['Open']);

  await client.pipelines.update({
    id: pipeline.id,
    name: pipeline.name,
    stages: stages.map(({ id, name, probability }) => ({ id, name, probability })),
    paymentTypes: [
      { type: 'card', title: 'Card' },
      { type: 'transfer', title: 'Transfer', mustCustomer: true },
      { type: 'voucher', title: 'Voucher', notSplit: true },
      { type: 'program', title: 'Program', requireCode: true },
      { type: 'qpay', title: 'QPay', online: true },
    ],
  });

  const phone = await addProduct(orgId, { name: 'Phone', price: 100_000 });

  const deal = await client.deals.create({
    stageId: stages[0]?.id ?? '',
    name: 'Order',
    lines: [{ productId: phone.id, quantity: 1 }],
  });

  return { client, deal };
};

describe('deal payments', () => {
  it('takes the pipeline’s payment types and cash, each by its own rules', async () => {
    const orgId = 'org-pay1';
    const { client, deal } = await setUp(orgId);

    const pay = (payments: Record<string, number>, customerCode?: string) =>
      client.deals.update({ id: deal.id, payments, customerCode });

    await expect(pay({ bitcoin: 1_000 })).rejects.toThrow(
      "bitcoin isn't a payment type of this pipeline",
    );
    await expect(pay({ transfer: 10_000 })).rejects.toThrow(
      'Transfer is only for a sale with a customer',
    );
    await expect(pay({ program: 10_000 })).rejects.toThrow("Program needs the customer's code");

    const customer = addCustomer(orgId, { firstName: 'Ada' });

    await client.deals.update({ id: deal.id, customerId: customer.id });
    await expect(pay({ program: 10_000 }, 'someone-else')).rejects.toThrow(
      "Program needs the customer's code",
    );

    // Paid nothing, a type is left out; a lower amount needs no code.
    expect(await pay({ program: 10_000, transfer: 20_000, cash: 0 }, customer.id)).toMatchObject({
      payments: { program: 10_000, transfer: 20_000 },
    });
    expect((await pay({ program: 5_000, transfer: 20_000, card: 0 })).payments).toEqual({
      program: 5_000,
      transfer: 20_000,
    });

    // A type that never splits pays alone.
    await expect(pay({ program: 5_000, voucher: 70_000 })).rejects.toThrow(
      'Voucher pays alone: take the other payments off',
    );
    await pay({ voucher: 100_000 });

    // An online type is paid by its invoices: what a member types for it is not kept.
    expect((await pay({ voucher: 100_000, qpay: 50_000 })).payments).toEqual({ voucher: 100_000 });
  });

  it('keeps payments in other currencies apart, one per type and currency', async () => {
    const { client, deal } = await setUp('org-pay2');

    addRate('org-pay2', 'USD', 3450);

    const payForeign = (foreignPayments: { type: string; currency: string; amount: number }[]) =>
      client.deals.update({ id: deal.id, foreignPayments });

    await expect(payForeign([{ type: 'card', currency: 'MNT', amount: 1_000 }])).rejects.toThrow(
      "A payment in MNT goes with the deal's payments",
    );
    await expect(
      payForeign([
        { type: 'card', currency: 'USD', amount: 1_000 },
        { type: 'card', currency: 'USD', amount: 2_000 },
      ]),
    ).rejects.toThrow('card is paid once per currency');
    await expect(payForeign([{ type: 'bitcoin', currency: 'USD', amount: 1_000 }])).rejects.toThrow(
      "bitcoin isn't a payment type of this pipeline",
    );

    const saved = await client.deals.update({
      id: deal.id,
      payments: { cash: 40_000 },
      foreignPayments: [{ type: 'card', currency: 'USD', amount: 2_000 }],
    });

    expect(saved).toMatchObject({
      totalAmount: 100_000,
      payments: { cash: 40_000 },
      foreignPayments: [{ type: 'card', currency: 'USD', amount: 2_000 }],
    });
  });

  it('pays with points only in the deal’s currency', async () => {
    const orgId = 'org-pay3';
    const client = clientAs(orgId);
    const { campaign } = await campaignIn(client, orgId);
    const { deal, points } = await dealIn(client, orgId, campaign);

    addRate(orgId, 'USD', 3450);
    await expect(
      client.deals.update({
        id: deal.id,
        foreignPayments: [{ type: points, currency: 'USD', amount: 1_000 }],
      }),
    ).rejects.toThrow('Points pays in MNT only');
  });

  it('starts a deal with payments by the same rules', async () => {
    const orgId = 'org-pay4';
    const { client } = await setUp(orgId);
    const { stages } = await pipelineWith(client, ['Open']);

    await expect(
      client.deals.create({
        stageId: stages[0]?.id ?? '',
        name: 'Cash sale',
        payments: { voucher: 1_000 },
      }),
    ).rejects.toThrow("voucher isn't a payment type of this pipeline");

    expect(
      await client.deals.create({
        stageId: stages[0]?.id ?? '',
        name: 'Cash sale',
        payments: { cash: 1_000 },
      }),
    ).toMatchObject({ payments: { cash: 1_000 } });
  });
});
