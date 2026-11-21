import { describe, expect, it } from 'vite-plus/test';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { walletIn } from '../../__tests__/helpers.ts';

// A pipeline or POS takes a wallet's points as a payment type keyed by the wallet.

describe('wallet payment types', () => {
  it('keys a wallet’s row by the wallet, names it after the wallet, and lists it once', async () => {
    const client = clientAs('org-wp1');
    const wallet = await walletIn(client, { name: 'Bonus' });
    const { pipeline } = await pipelineWith(client, ['Open']);

    const saved = await client.pipelines.update({
      id: pipeline.id,
      name: pipeline.name,
      paymentTypes: [
        { type: 'cash', title: 'Cash' },
        { walletId: wallet.id },
        { walletId: wallet.id, title: 'Again' },
      ],
    });

    expect(saved.paymentTypes).toEqual([
      { type: 'cash', title: 'Cash' },
      { type: `loyalty_${wallet.id}`, title: 'Bonus', walletId: wallet.id },
    ]);
  });

  it('keeps loyalty_ codes for wallets and deals to customer wallets', async () => {
    const client = clientAs('org-wp2');
    const companies = await walletIn(client, { name: 'Partners', ownerType: 'company' });
    const { pipeline } = await pipelineWith(client, ['Open']);

    const save = (paymentTypes: Parameters<typeof client.pipelines.update>[0]['paymentTypes']) =>
      client.pipelines.update({ id: pipeline.id, name: pipeline.name, paymentTypes });

    await expect(save([{ type: 'loyalty_x', title: 'Fake points' }])).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });

    await expect(save([{ walletId: companies.id }])).rejects.toThrow(
      '"Partners" holds company points; these sales pay with customer points',
    );

    // A till sells to companies too.
    const till = await client.pos.create({
      name: 'Till',
      paymentTypes: [{ walletId: companies.id }],
    });

    expect(till.paymentTypes).toEqual([
      { type: `loyalty_${companies.id}`, title: 'Partners', walletId: companies.id },
    ]);
  });

  it('refuses another organisation’s wallet and an archived one', async () => {
    const client = clientAs('org-wp3');
    const other = await walletIn(clientAs('org-wp3-other'));
    const archived = await walletIn(client);
    const { pipeline } = await pipelineWith(client, ['Open']);

    await client.loyaltyWallets.archive({ id: archived.id });

    await expect(
      client.pipelines.update({
        id: pipeline.id,
        name: pipeline.name,
        paymentTypes: [{ walletId: other.id }],
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await expect(
      client.pipelines.update({
        id: pipeline.id,
        name: pipeline.name,
        paymentTypes: [{ walletId: archived.id }],
      }),
    ).rejects.toThrow('is archived');
  });
});
