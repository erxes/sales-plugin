import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { deliverEvent } from '#/modules/erkhet/__tests__/helpers.ts';
import { resyncUnits } from '#/modules/teams/sync.ts';
import { ClientConfig, ConfigRevision } from '#/modules/pos/client/contract.ts';
import { startApp } from '#/test/app.ts';
import { clientAs, unitIn } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { removeUnit } from '#/test/fake-units.ts';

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

/** The revision the hub asks for every 30 s. */
const revisionOf = async (token: string) =>
  ConfigRevision.parse((await app.callPos(token, '/config/revision')).json).revision;

/** Whether the change moved the till's revision, so its hub pulls the config again. */
const moves = async (token: string, change: () => Promise<unknown>) => {
  const before = await revisionOf(token);

  await change();

  return (await revisionOf(token)) > before;
};

describe("a POS's config revision", () => {
  it('is the one its config was built at, and pulling the config leaves it', async () => {
    const till = await clientAs('org-rev1').pos.create({ name: 'Till' });
    const revision = await revisionOf(till.token);
    const pulled = ClientConfig.parse((await app.callPos(till.token, '/config')).json);

    expect(pulled.pos.configRevision).toBe(revision);
    expect(await revisionOf(till.token)).toBe(revision);
  });

  it('moves with its settings, menu, tables, payments and its staff’s till passwords', async () => {
    const orgId = 'org-rev2';
    const client = clientAs(orgId);
    const tea = await addProduct(orgId, { name: 'Tea' });
    const till = await client.pos.create({ name: 'Till', cashierIds: ['cashier-1'] });
    const bar = await client.pos.create({ name: 'Bar' });

    const own = [
      () => client.pos.update({ id: till.id, name: 'Front till', cashierIds: ['cashier-1'] }),
      () =>
        client.pos.setProductGroups({
          posId: till.id,
          groups: [{ name: 'Drinks', productIds: [tea.id] }],
        }),
      () => client.pos.setSlots({ posId: till.id, slots: [{ code: 'T1' }] }),
      () => client.pos.setPayments({ id: till.id, gatewayIds: [], ebarimtId: null }),
      () => client.posPasswords.set({ userId: 'cashier-1', password: 'Till-pass-1' }),
      () => client.posPasswords.remove({ userId: 'cashier-1' }),
    ];

    // One at a time: each is checked against the revision the one before left.
    const moved = await own.reduce<Promise<boolean[]>>(
      async (done, change) => [...(await done), await moves(till.token, change)],
      Promise.resolve([]),
    );

    expect(moved).toEqual(own.map(() => true));
    // Nothing of the bar's changed, and it has no cashier the passwords were for.
    expect(await revisionOf(bar.token)).toBe(0);
  });

  it('moves for every POS when prices, receipt rules or a product change', async () => {
    const orgId = 'org-rev3';
    const client = clientAs(orgId);
    const tea = await addProduct(orgId, { name: 'Tea', price: 1_000 });
    const till = await client.pos.create({ name: 'Till' });
    const other = await clientAs('org-rev3-other').pos.create({ name: 'Elsewhere' });

    await client.pos.setProductGroups({
      posId: till.id,
      groups: [{ name: 'Drinks', productIds: [tea.id] }],
    });

    const plan = await client.pricing.create({ name: 'Draft', productIds: [tea.id] });

    expect(
      await moves(till.token, () =>
        client.pricing.update({
          id: plan.id,
          plan: {
            name: 'Base',
            type: 'subtraction',
            value: 100,
            priority: 'posBase',
            productIds: [tea.id],
          },
        }),
      ),
    ).toBe(true);

    // The pull that follows sells at the plan's price.
    const pulled = ClientConfig.parse((await app.callPos(till.token, '/config')).json);

    expect(pulled.productGroups[0]?.products).toEqual([expect.objectContaining({ price: 900 })]);

    expect(
      await moves(till.token, () =>
        client.pricingFixedValues.save({
          planId: plan.id,
          values: [{ productId: tea.id, newPrice: 800 }],
        }),
      ),
    ).toBe(true);
    expect(await moves(till.token, () => client.pricing.remove({ id: plan.id }))).toBe(true);

    expect(
      await moves(till.token, () =>
        client.ebarimtRules.create({
          title: 'Books',
          kind: 'ctax',
          taxPercent: 1,
          categoryIds: ['b'],
        }),
      ),
    ).toBe(true);
    expect(
      await moves(till.token, () =>
        client.ebarimtGroups.create({ mainProductId: tea.id, subProductId: 'cup' }),
      ),
    ).toBe(true);

    // Core changed the product: its price may be on the menu.
    expect(
      await moves(till.token, () =>
        deliverEvent(app, orgId, 'core.product.updated', { entityId: tea.id }),
      ),
    ).toBe(true);

    expect(await revisionOf(other.token)).toBe(0);
  });

  it('moves when core removes the branch the POS sells for', async () => {
    const orgId = 'org-rev4';
    const branch = await unitIn(orgId, { kind: 'branch', name: 'Airport' });
    const till = await clientAs(orgId).pos.create({ name: 'Till', branchId: branch.id });

    expect(
      await moves(till.token, async () => {
        removeUnit(orgId, branch.id);
        await resyncUnits(orgId);
      }),
    ).toBe(true);
    expect((await clientAs(orgId).pos.get({ id: till.id })).branchId).toBeNull();
  });

  it('answers only a POS token sales knows', async () => {
    const { status } = await app.callPos(`pos_${'z'.repeat(43)}`, '/config/revision');

    expect(status).toBe(401);
  });
});
