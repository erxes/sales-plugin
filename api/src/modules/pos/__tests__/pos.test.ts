import { describe, expect, it } from 'vite-plus/test';
import { permission } from '#/core.ts';
import { clientAs } from '#/test/client.ts';

const forbidden = { code: 'FORBIDDEN' };

describe('pos setup', () => {
  it('creates a POS with a token shown once, lists, changes and removes it', async () => {
    const client = clientAs('org-p1');

    const created = await client.pos.create({
      name: 'Main till',
      paymentTypes: [{ type: 'voucher', title: 'Voucher' }],
      allowTypes: ['eat', 'take'],
    });

    expect(created.token).toMatch(/^pos_/);
    expect(created).toMatchObject({ name: 'Main till', serviceChargePercent: 0 });

    const [listed] = await client.pos.list({});

    expect(listed?.id).toBe(created.id);
    expect(listed?.tokenIssuedAt).toBeInstanceOf(Date);
    expect(listed).not.toHaveProperty('token');

    await expect(
      client.pos.update({
        id: created.id,
        name: 'Front till',
        banFractions: true,
        allowTypes: ['eat', 'take'],
      }),
    ).resolves.toMatchObject({
      name: 'Front till',
      banFractions: true,
      allowTypes: ['eat', 'take'],
    });
    await expect(client.pos.list({ search: 'front' })).resolves.toHaveLength(1);
    await expect(client.pos.list({ search: 'back' })).resolves.toHaveLength(0);

    const { token } = await client.pos.issueClientToken({ id: created.id });

    expect(token).not.toBe(created.token);

    await expect(client.pos.remove({ id: created.id })).resolves.toEqual({ id: created.id });
    await expect(client.pos.get({ id: created.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('saves menu groups and tables in place, keeping ids it knows', async () => {
    const client = clientAs('org-p2');
    const { id: posId } = await client.pos.create({ name: 'Cafe' });

    const [drinks, food] = await client.pos.setProductGroups({
      posId,
      groups: [
        { name: 'Drinks', categoryIds: ['cat-drinks'] },
        { name: 'Food', productIds: ['p1'] },
      ],
    });

    const regrouped = await client.pos.setProductGroups({
      posId,
      groups: [
        { id: food?.id, name: 'Meals', productIds: ['p1', 'p2'] },
        { id: 'made-up', name: 'Desserts' },
      ],
    });

    expect(regrouped.map((group) => group.name)).toEqual(['Meals', 'Desserts']);
    expect(regrouped[0]?.id).toBe(food?.id);
    expect(regrouped.map((group) => group.id)).not.toContain(drinks?.id);
    expect(regrouped[1]?.id).not.toBe('made-up');

    const slots = await client.pos.setSlots({
      posId,
      slots: [{ code: 'T1', name: 'Window' }, { code: 'T2' }],
    });

    const swapped = await client.pos.setSlots({
      posId,
      slots: [
        { id: slots[0]?.id, code: 'T2', name: 'Window' },
        { id: slots[1]?.id, code: 'T1' },
      ],
    });

    expect(swapped.map((slot) => [slot.code, slot.name])).toEqual([
      ['T1', null],
      ['T2', 'Window'],
    ]);
    await expect(
      client.pos.setSlots({ posId, slots: [{ code: 'A' }, { code: 'A' }] }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    const detail = await client.pos.get({ id: posId });

    expect(detail.productGroups).toHaveLength(2);
    expect(detail.slots).toHaveLength(2);
  });

  it("keeps each organisation's POS to itself", async () => {
    const mine = await clientAs('org-p3').pos.create({ name: 'Mine' });
    const other = clientAs('org-p4');

    await expect(other.pos.list({})).resolves.toEqual([]);
    await expect(other.pos.get({ id: mine.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(other.pos.remove({ id: mine.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(other.posOrders.list({ posId: mine.id })).resolves.toMatchObject({ items: [] });
    await expect(other.posCovers.list({})).resolves.toMatchObject({ items: [] });
  });

  it('refuses members without the POS permissions', async () => {
    const viewer = clientAs('org-p5', [permission('pos.view')]);
    const nobody = clientAs('org-p5', []);

    await expect(viewer.pos.list({})).resolves.toEqual([]);
    await expect(viewer.pos.create({ name: 'X' })).rejects.toMatchObject(forbidden);
    await expect(nobody.pos.list({})).rejects.toMatchObject(forbidden);
    await expect(viewer.posOrders.list({})).rejects.toMatchObject(forbidden);
    await expect(viewer.posOrders.products({})).rejects.toMatchObject(forbidden);
    await expect(viewer.posOrders.changePayments({ id: 'x', cashAmount: 1 })).rejects.toMatchObject(
      forbidden,
    );
    await expect(viewer.posCovers.list({})).rejects.toMatchObject(forbidden);
    await expect(viewer.posCovers.remove({ id: 'x' })).rejects.toMatchObject(forbidden);
  });
});
