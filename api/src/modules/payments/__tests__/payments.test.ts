import { describe, expect, it } from 'vite-plus/test';
import { permission } from '#/core.ts';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { addEbarimtConfig } from '#/test/fake-ebarimt.ts';
import { addGateway } from '#/test/fake-payments.ts';

describe('payments card', () => {
  it("offers core's active gateways and every eBarimt config", async () => {
    const orgId = 'org-pay1';
    const qpay = addGateway(orgId, { name: 'QPay main' });

    addGateway(orgId, { name: 'Old', status: 'disabled' });

    const main = addEbarimtConfig(orgId, { name: 'Main shop', posApiUrl: 'http://main.test' });

    const off = addEbarimtConfig(orgId, {
      name: 'Closed branch',
      posApiUrl: 'http://closed.test',
      status: 'disabled',
    });

    const options = await clientAs(orgId, [permission('pos.view')]).payments.options();

    expect(options).toEqual({
      gateways: [
        { id: qpay.id, key: 'qpay', name: 'QPay main', integrationName: 'QPay', pays: 'bank-qr' },
      ],
      ebarimtConfigs: [
        { id: main.id, name: 'Main shop', isDefault: true, status: 'active' },
        { id: off.id, name: 'Closed branch', isDefault: false, status: 'disabled' },
      ],
    });
    await expect(clientAs('org-pay1-other').payments.options()).resolves.toEqual({
      gateways: [],
      ebarimtConfigs: [],
    });
  });

  it("saves a POS's and a pipeline's choice once core has every id", async () => {
    const orgId = 'org-pay2';
    const client = clientAs(orgId);
    const pos = await client.pos.create({ name: 'Till' });
    const { pipeline } = await pipelineWith(client);
    const qpay = addGateway(orgId, { name: 'QPay' });
    const card = addGateway(orgId, { name: 'Card', key: 'golomt' });
    const branch = addEbarimtConfig(orgId, { posApiUrl: 'http://branch.test' });

    await expect(
      client.pos.setPayments({ id: pos.id, gatewayIds: [card.id, qpay.id], ebarimtId: branch.id }),
    ).resolves.toEqual({ id: pos.id, paymentGatewayIds: [card.id, qpay.id], ebarimtId: branch.id });
    await expect(client.pos.get({ id: pos.id })).resolves.toMatchObject({
      paymentGatewayIds: [card.id, qpay.id],
      ebarimtId: branch.id,
    });

    // The POS form's own save leaves the choice alone.
    await client.pos.update({ id: pos.id, name: 'Front till' });
    await expect(client.pos.get({ id: pos.id })).resolves.toMatchObject({
      paymentGatewayIds: [card.id, qpay.id],
    });

    await expect(
      client.pipelines.setPayments({ id: pipeline.id, gatewayIds: [], ebarimtId: branch.id }),
    ).resolves.toMatchObject({ paymentGatewayIds: [], ebarimtId: branch.id });

    const refused = { code: 'BAD_REQUEST' };

    await expect(
      client.pos.setPayments({ id: pos.id, gatewayIds: ['gone'], ebarimtId: null }),
    ).rejects.toMatchObject({ ...refused, message: 'No such payment account' });
    await expect(
      client.pos.setPayments({ id: pos.id, gatewayIds: [], ebarimtId: 'gone' }),
    ).rejects.toMatchObject({ ...refused, message: 'No such eBarimt config' });
    await expect(
      client.pos.setPayments({ id: pos.id, gatewayIds: [qpay.id, qpay.id], ebarimtId: null }),
    ).rejects.toMatchObject(refused);
    // Another organisation's POS is not found, even naming this one's gateways.
    await expect(
      clientAs('org-pay2-other').pos.setPayments({ id: pos.id, gatewayIds: [], ebarimtId: null }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('needs pos.view or pipeline.manage to read, and pos.manage or pipeline.manage to change', async () => {
    const orgId = 'org-pay3';
    const pos = await clientAs(orgId).pos.create({ name: 'Till' });
    const { pipeline } = await pipelineWith(clientAs(orgId));
    const forbidden = { code: 'FORBIDDEN' };
    const dealsOnly = clientAs(orgId, [permission('deal.view')]);
    const posViewer = clientAs(orgId, [permission('pos.view')]);
    const choice = { gatewayIds: [], ebarimtId: null };

    await expect(dealsOnly.payments.options()).rejects.toMatchObject(forbidden);
    await expect(posViewer.payments.options()).resolves.toBeTruthy();
    await expect(posViewer.pos.setPayments({ id: pos.id, ...choice })).rejects.toMatchObject(
      forbidden,
    );
    await expect(
      dealsOnly.pipelines.setPayments({ id: pipeline.id, ...choice }),
    ).rejects.toMatchObject(forbidden);
    await expect(
      clientAs(orgId, [permission('pipeline.manage')]).pipelines.setPayments({
        id: pipeline.id,
        ...choice,
      }),
    ).resolves.toMatchObject({ id: pipeline.id });
  });
});
