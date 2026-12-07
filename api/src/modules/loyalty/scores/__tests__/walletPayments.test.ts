import { describe, expect, it } from 'vite-plus/test';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { addWallet, editWallet } from '#/test/fake-loyalty-reads.ts';

// A pipeline or POS takes a core wallet's points as a payment type keyed by the wallet: one core
// lists for sales, live, of the owners its sales have.

describe('wallet payment types', () => {
  it('keys a wallet’s row by the wallet, names it after the wallet, and lists it once', async () => {
    const client = clientAs('org-wp1');
    const wallet = addWallet('org-wp1', { name: 'Bonus' });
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
    const companies = addWallet('org-wp2', { name: 'Partners', ownerType: 'company' });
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

  it('refuses another organisation’s wallet, one not shared with sales, and an archived one', async () => {
    const client = clientAs('org-wp3');
    const other = addWallet('org-wp3-other');
    const unshared = addWallet('org-wp3', { plugins: ['ecommerce'] });
    const archived = addWallet('org-wp3');
    const { pipeline } = await pipelineWith(client, ['Open']);

    editWallet('org-wp3', archived.id, { archivedAt: new Date().toISOString() });

    const save = (walletId: string) =>
      client.pipelines.update({
        id: pipeline.id,
        name: pipeline.name,
        paymentTypes: [{ walletId }],
      });

    const notListed: unknown = expect.stringContaining('no longer lists Sales');

    for (const wallet of [other, unshared]) {
      await expect(save(wallet.id)).rejects.toMatchObject({
        code: 'BAD_REQUEST',
        message: notListed,
        data: { walletId: wallet.id },
      });
    }

    await expect(save(archived.id)).rejects.toThrow('is archived');
  });

  it('lists the wallets core shares with sales, archived ones marked', async () => {
    const org = 'org-wp4';
    const client = clientAs(org);
    const live = addWallet(org, { name: 'Bonus' });
    const archived = addWallet(org, { name: 'Old', archivedAt: new Date().toISOString() });

    addWallet(org, { name: 'Shop only', plugins: ['ecommerce'] });

    expect(await client.loyaltyWallets.list()).toMatchObject([
      { id: live.id, name: 'Bonus', archived: false },
      { id: archived.id, name: 'Old', archived: true },
    ]);
  });
});
