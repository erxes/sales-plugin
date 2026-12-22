import { describe, expect, it, vi } from 'vite-plus/test';
import { core, permission } from '#/core.ts';
import { clientAs, pipelineWith } from '#/test/client.ts';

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

    const source = { conversationId: 'private-source' };
    vi.mocked(core.fetchPlugin).mockResolvedValueOnce(Response.json(source));

    const deal = await owner.deals.create({
      conversationProof: 'receipt',
      stageId: open?.id ?? '',
      name: 'Laptop',
      assignedUserIds: ['ann'],
      lines: [{ name: 'Laptop', quantity: 2, unitPrice: 1500 }],
    });

    expect(await seller.deals.fromConversation(source)).toEqual({ deal: null, canCreate: false });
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

describe('a Sales deal from Frontline', () => {
  it('requires a verified source and commits one visible deal per conversation', async () => {
    const org = 'org-deal-source';
    const owner = clientAs(org);
    const { stages } = await pipelineWith(owner, ['Open']);
    const input = { stageId: stages[0]?.id ?? '', name: 'Quote', conversationProof: 'receipt' };
    const source = { conversationId: 'c1' };
    const verify = vi.mocked(core.fetchPlugin);
    verify.mockResolvedValueOnce(new Response(null, { status: 403 }));
    await expect(owner.deals.create(input)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    verify.mockImplementation(async () => Response.json(source));
    const deal = await owner.deals.create(input);
    expect(verify).toHaveBeenCalledWith(
      org,
      'frontline',
      '/deal-source',
      expect.objectContaining({
        body: JSON.stringify({ proof: 'receipt', userId: 'user-org-deal-source' }),
      }),
    );
    await expect(owner.deals.create(input)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await owner.deals.list({})).items).toHaveLength(1);
    expect(await owner.deals.fromConversation(source)).toEqual({
      deal: { id: deal.id, name: 'Quote' },
      canCreate: false,
    });
    expect(await owner.deals.fromConversation({ conversationId: 'c2' })).toEqual({
      deal: null,
      canCreate: true,
    });
    expect((await clientAs('other-org').deals.fromConversation(source)).deal).toBeNull();
    await owner.deals.remove({ id: deal.id });
    expect((await owner.deals.fromConversation(source)).deal).toBeNull();
  });
});
