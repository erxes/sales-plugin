import { describe, expect, it } from 'vite-plus/test';
import { permission } from '#/core.ts';
import { clientAs } from '#/test/client.ts';

/** Accounting, reading through `core.fetchPlugin` with the reads the owner approved. */
const accounting = (orgId: string) =>
  clientAs(orgId, [permission('deal.view'), permission('pos_order.view')], 'plugin:accounting');

describe('another plugin reading sales', () => {
  it('sees every deal its read covers, in private and own-only pipelines too', async () => {
    const owner = clientAs('org-pr1');
    const board = await owner.boards.create({ name: 'B' });

    const pipeline = await owner.pipelines.create({
      boardId: board.id,
      name: 'Private, own only',
      visibility: 'private',
      onlyOwnDeals: true,
      stages: [{ name: 'Open' }],
    });

    const [open] = (await owner.pipelines.get({ id: pipeline.id })).stages;
    const seller = clientAs('org-pr1', [permission('deal.view'), permission('deal.manage')], 'ann');

    const deal = await owner.deals.create({
      stageId: open?.id ?? '',
      name: 'Laptop',
      assignedUserIds: ['ann'],
      lines: [{ name: 'Laptop', quantity: 2, unitPrice: 1500 }],
    });

    await expect(seller.deals.get({ id: deal.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(accounting('org-pr1').deals.get({ id: deal.id })).resolves.toMatchObject({
      name: 'Laptop',
      lines: [{ quantity: 2, unitPrice: 1500 }],
    });
  });

  it('never changes sales, even with a manage permission', async () => {
    const owner = clientAs('org-pr2');
    const board = await owner.boards.create({ name: 'B' });
    const writer = clientAs('org-pr2', [permission('board.manage')], 'plugin:accounting');

    await expect(writer.boards.update({ id: board.id, name: 'Renamed' })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });
});
