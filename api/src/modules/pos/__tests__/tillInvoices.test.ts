import { afterAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { TillInvoice } from '#/modules/pos/client/contract.ts';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { addGateway, coreInvoices, payInvoice } from '#/test/fake-payments.ts';

// A till's online payment: core's invoice through a gateway the POS offers, which the till asks
// after until it is paid, and cancels when the cashier backs out.

const app = await startApp();

afterAll(app.close);

const Message = z.object({ message: z.string() });

const setUp = async (orgId: string) => {
  const qpay = addGateway(orgId, { name: 'QPay shop' });
  const { token } = await clientAs(orgId).pos.create({ name: 'Till' });

  return { qpay, token };
};

const ask = (gatewayId: string) => ({
  orderId: 'till-order-1',
  number: '20261125_0001',
  amount: 450_000,
  gatewayId,
});

describe('a till’s invoices', () => {
  it('makes core’s invoice without a tax receipt, and reads it paid', async () => {
    const { qpay, token } = await setUp('org-ti1');

    const created = await app.callPos(token, '/invoices', ask(qpay.id));

    expect(created.status).toBe(200);

    const invoice = TillInvoice.parse(created.json);

    expect(invoice).toMatchObject({ gatewayId: qpay.id, status: 'pending', amount: 450_000 });
    expect(invoice.payment.qrText).toBeTruthy();
    expect(coreInvoices('org-ti1')).toMatchObject([
      {
        referenceType: 'pos_order',
        referenceId: 'till-order-1',
        // Core's eBarimt activity finds the order's receipts by the number the till prints.
        referenceNumber: '20261125_0001',
        taxReceipt: false,
        description: 'Till 20261125_0001',
      },
    ]);

    payInvoice('org-ti1', invoice.id);

    const checked = await app.callPos(token, '/invoices/check', { id: invoice.id });

    expect(TillInvoice.parse(checked.json)).toMatchObject({ status: 'paid', paidAmount: 450_000 });
  });

  it('cancels a waiting invoice the cashier backed out of', async () => {
    const { qpay, token } = await setUp('org-ti2');
    const invoice = TillInvoice.parse((await app.callPos(token, '/invoices', ask(qpay.id))).json);

    const cancelled = await app.callPos(token, '/invoices/cancel', { id: invoice.id });

    expect(TillInvoice.parse(cancelled.json)).toMatchObject({ status: 'cancelled' });
  });

  it('refuses a gateway the POS does not offer', async () => {
    const { token } = await setUp('org-ti3');
    const refused = await app.callPos(token, '/invoices', ask('no-such-gateway'));

    expect(refused.status).toBe(400);
    expect(Message.parse(refused.json).message).toBe('This payment account is not offered here');
  });

  it('shows one POS’s invoice to no other till, and none without a token', async () => {
    const { qpay, token } = await setUp('org-ti4');
    const { token: other } = await clientAs('org-ti4').pos.create({ name: 'Other till' });
    const invoice = TillInvoice.parse((await app.callPos(token, '/invoices', ask(qpay.id))).json);

    await expect(app.callPos(other, '/invoices/check', { id: invoice.id })).resolves.toMatchObject({
      status: 404,
    });
    await expect(app.callPos(other, '/invoices/cancel', { id: invoice.id })).resolves.toMatchObject(
      { status: 404 },
    );
    await expect(
      app.callPos('pos_unknown', '/invoices/check', { id: invoice.id }),
    ).resolves.toMatchObject({ status: 401 });
  });
});
