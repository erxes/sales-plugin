import type { Invoice } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { deliverEvent } from '#/modules/erkhet/__tests__/helpers.ts';
import { startApp } from '#/test/app.ts';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { addProduct, fakeCore } from '#/test/fake-core.ts';
import { addGateway, coreInvoices, payInvoice, refundInvoice } from '#/test/fake-payments.ts';

// Core signs events; here the token `core` stands for a valid signature.
vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();

  return {
    ...sdk,
    verifyCoreEvent: async (authorization: string | undefined | null, body: string) => {
      if (authorization !== 'Bearer core') throw new Error('invalid signature');

      return sdk.DeliveredEvent.parse(JSON.parse(body));
    },
  };
});

const app = await startApp();

afterAll(app.close);

/** A pipeline that takes QPay invoices and cards, and a deal of one phone (100_000) in it. */
const setUp = async (orgId: string) => {
  const client = clientAs(orgId);
  const { pipeline, stages } = await pipelineWith(client, ['Open']);

  await client.pipelines.update({
    id: pipeline.id,
    name: pipeline.name,
    stages: stages.map(({ id, name, probability }) => ({ id, name, probability })),
    paymentTypes: [
      { type: 'card', title: 'Card' },
      { type: 'qpay', title: 'QPay', online: true },
    ],
    numberFormat: 'D-',
    numberSize: 3,
  });

  const phone = await addProduct(orgId, { name: 'Phone', price: 100_000 });

  const deal = await client.deals.create({
    stageId: stages[0]?.id ?? '',
    name: 'Order',
    lines: [{ productId: phone.id, quantity: 1 }],
  });

  return { client, deal, pipeline };
};

/** Core telling the plugin about its invoice, with what the event carries. */
const tell = (
  orgId: string,
  type: string,
  invoice: Invoice | undefined,
  extra: Record<string, unknown> = {},
) =>
  deliverEvent(
    app,
    orgId,
    type,
    {},
    {
      invoiceId: invoice?.id,
      source: invoice?.source,
      referenceType: invoice?.referenceType,
      referenceId: invoice?.referenceId,
      amount: invoice?.amount,
      currency: invoice?.currency,
      method: invoice?.method,
      metadata: invoice?.metadata,
      lines: [],
      ...extra,
    },
  );

const asked = (orgId: string, id: string) =>
  coreInvoices(orgId).find((invoice) => invoice.id === id);

describe('online invoices on deals', () => {
  it('puts what an invoice paid on its deal, less refunds, however often core tells', async () => {
    const orgId = 'org-inv1';
    const { client, deal } = await setUp(orgId);

    const ask = (paymentType: string, amount: number) =>
      client.dealInvoices.create({ dealId: deal.id, paymentType, amount });

    await expect(ask('card', 10_000)).rejects.toThrow(
      "card isn't an online payment type of this pipeline",
    );
    await expect(ask('qpay', 100_001)).rejects.toThrow(
      'The invoice asks for more than the deal has left to pay',
    );

    const invoice = await ask('qpay', 60_000);

    expect(invoice).toMatchObject({
      dealId: deal.id,
      paymentType: 'qpay',
      amount: 60_000,
      currency: 'MNT',
      status: 'pending',
      payment: { shortUrl: `https://pay.test/${invoice.id}` },
    });
    // Sales issues the deal's eBarimt receipt itself; core's activity finds it by the deal's number.
    expect(asked(orgId, invoice.id)).toMatchObject({
      referenceType: 'deal',
      referenceId: deal.id,
      referenceNumber: 'D-001',
      taxReceipt: false,
      metadata: { paymentType: 'qpay' },
    });

    // A waiting invoice counts as asked for.
    await expect(ask('qpay', 50_000)).rejects.toThrow(
      'The invoice asks for more than the deal has left to pay',
    );

    const paid = payInvoice(orgId, invoice.id);
    const told = await tell(orgId, 'core.payment.paid', paid, { paidAmount: 60_000 });

    expect(told.status).toBe(204);
    await tell(orgId, 'core.payment.paid', paid, { paidAmount: 60_000 });
    expect((await client.deals.get({ id: deal.id })).payments).toEqual({ qpay: 60_000 });
    expect(await client.dealInvoices.list({ dealId: deal.id })).toMatchObject([
      { id: invoice.id, status: 'paid', paidAmount: 60_000 },
    ]);

    // A member saving the other payments keeps what the invoice paid.
    await client.deals.update({ id: deal.id, payments: { cash: 40_000 } });
    expect((await client.deals.get({ id: deal.id })).payments).toEqual({
      cash: 40_000,
      qpay: 60_000,
    });

    const partly = refundInvoice(orgId, invoice.id, 20_000);

    await tell(orgId, 'core.payment.refunded', partly, {
      refundAmount: 20_000,
      refundPointsAmount: null,
      refundedAmount: 20_000,
    });
    expect((await client.deals.get({ id: deal.id })).payments).toEqual({
      cash: 40_000,
      qpay: 40_000,
    });

    const fully = refundInvoice(orgId, invoice.id, 40_000);

    await tell(orgId, 'core.payment.refunded', fully, {
      refundAmount: 40_000,
      refundPointsAmount: null,
      refundedAmount: 60_000,
    });
    // A late paid event does not undo the refund.
    await tell(orgId, 'core.payment.paid', paid, { paidAmount: 60_000 });
    expect((await client.deals.get({ id: deal.id })).payments).toEqual({ cash: 40_000 });
    expect(await client.dealInvoices.list({ dealId: deal.id })).toMatchObject([
      { status: 'refunded', refundedAmount: 60_000 },
    ]);
  });

  it('reads an invoice from core and settles it when its event has not come', async () => {
    const orgId = 'org-inv2';
    const { client, deal } = await setUp(orgId);

    const invoice = await client.dealInvoices.create({
      dealId: deal.id,
      paymentType: 'qpay',
      amount: 30_000,
    });

    payInvoice(orgId, invoice.id);

    expect(await client.dealInvoices.get({ id: invoice.id })).toMatchObject({
      status: 'paid',
      paidAmount: 30_000,
      payment: { qrText: `qr:${invoice.id}` },
    });
    expect((await client.deals.get({ id: deal.id })).payments).toEqual({ qpay: 30_000 });

    // Expired unpaid, an invoice pays nothing; another plugin's invoice is none of sales'.
    const late = await client.dealInvoices.create({
      dealId: deal.id,
      paymentType: 'qpay',
      amount: 10_000,
    });

    await tell(orgId, 'core.payment.expired', asked(orgId, late.id));

    const other = payInvoice(orgId, late.id);

    await tell(orgId, 'core.payment.paid', { ...other, source: 'ecom' }, { paidAmount: 10_000 });

    expect((await client.dealInvoices.list({ dealId: deal.id })).map((row) => row.status)).toEqual([
      'expired',
      'paid',
    ]);
    expect((await client.deals.get({ id: deal.id })).payments).toEqual({ qpay: 30_000 });
  });

  it('records an invoice core tells of before its own save finished', async () => {
    const orgId = 'org-inv3';
    const { client, deal } = await setUp(orgId);

    const made = await fakeCore.forOrg(orgId).payments.createInvoice({
      amount: 25_000,
      description: 'Order',
      referenceType: 'deal',
      referenceId: deal.id,
      metadata: { paymentType: 'qpay', createdBy: 'member-1' },
    });

    await tell(orgId, 'core.payment.paid', payInvoice(orgId, made.id), { paidAmount: 25_000 });

    expect((await client.deals.get({ id: deal.id })).payments).toEqual({ qpay: 25_000 });
    expect(await client.dealInvoices.list({ dealId: deal.id })).toMatchObject([
      { paymentType: 'qpay', amount: 25_000, status: 'paid', createdBy: 'member-1' },
    ]);
  });

  it("goes through the gateway picked among the pipeline's, or its only one", async () => {
    const orgId = 'org-inv4';
    const { client, deal, pipeline } = await setUp(orgId);
    const qpay = addGateway(orgId, { name: 'QPay main' });
    const card = addGateway(orgId, { name: 'Golomt', key: 'golomt', integrationName: 'Golomt' });

    addGateway(orgId, { name: 'Old QPay', status: 'disabled' });

    const ask = (gatewayId?: string) =>
      client.dealInvoices.create({
        dealId: deal.id,
        paymentType: 'qpay',
        amount: 1_000,
        gatewayId,
      });

    // None picked: every active gateway is offered, and core's default takes an invoice.
    await expect(client.dealInvoices.gateways({ dealId: deal.id })).resolves.toMatchObject({
      own: false,
      gateways: [
        { id: qpay.id, name: 'QPay main' },
        { id: card.id, integrationName: 'Golomt' },
      ],
    });
    expect(asked(orgId, (await ask()).id)).toMatchObject({ gatewayId: 'gateway-test' });

    await expect(
      client.pipelines.setPayments({
        id: pipeline.id,
        gatewayIds: [addGateway('org-inv4-other', { name: 'Theirs' }).id],
        ebarimtId: null,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST', message: 'No such payment account' });

    await client.pipelines.setPayments({ id: pipeline.id, gatewayIds: [card.id], ebarimtId: null });

    expect(asked(orgId, (await ask()).id)).toMatchObject({ gatewayId: card.id });
    await expect(ask(qpay.id)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'This payment account is not offered here',
    });

    await client.pipelines.setPayments({
      id: pipeline.id,
      gatewayIds: [card.id, qpay.id],
      ebarimtId: null,
    });

    await expect(client.pipelines.get({ id: pipeline.id })).resolves.toMatchObject({
      paymentGatewayIds: [card.id, qpay.id],
      ebarimtId: null,
    });
    await expect(client.dealInvoices.gateways({ dealId: deal.id })).resolves.toMatchObject({
      own: true,
      gateways: [{ id: card.id }, { id: qpay.id }],
    });
    expect(asked(orgId, (await ask(qpay.id)).id)).toMatchObject({
      gatewayId: qpay.id,
      taxReceipt: false,
    });
    // Two to pick from and none picked: core's default.
    expect(asked(orgId, (await ask()).id)).toMatchObject({ gatewayId: 'gateway-test' });
  });
});
