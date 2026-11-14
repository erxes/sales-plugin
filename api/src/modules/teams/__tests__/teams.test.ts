import { describe, expect, it } from 'vite-plus/test';
import { permission } from '#/core.ts';
import { clientAs, pipelineWith } from '#/test/client.ts';

const seller = [permission('deal.view'), permission('deal.manage')];

describe('teams', () => {
  it('keeps departments in a tree with their members', async () => {
    const owner = clientAs('org-t1');

    const sales = await owner.teams.create({
      kind: 'department',
      name: 'Sales',
      supervisorId: 'boss',
    });

    const retail = await owner.teams.create({
      kind: 'department',
      name: 'Retail',
      parentId: sales.id,
      memberIds: ['ann', 'bob', 'ann'],
    });

    expect(retail).toMatchObject({ parentId: sales.id, memberIds: ['ann', 'bob'] });
    await expect(owner.teams.update({ id: sales.id, parentId: retail.id })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(
      owner.teams.create({ kind: 'branch', name: 'Shop', parentId: sales.id }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    await owner.teams.update({ id: retail.id, memberIds: ['cid'] });

    expect(await owner.teams.list({ kind: 'department' })).toMatchObject([
      { name: 'Retail', memberIds: ['cid'] },
      { name: 'Sales', memberIds: [] },
    ]);
  });

  it('removing a team moves its teams up and takes it off records', async () => {
    const owner = clientAs('org-t2');
    const top = await owner.teams.create({ kind: 'department', name: 'Top' });

    const middle = await owner.teams.create({
      kind: 'department',
      name: 'Middle',
      parentId: top.id,
    });

    const leaf = await owner.teams.create({
      kind: 'department',
      name: 'Leaf',
      parentId: middle.id,
    });

    const { stages } = await pipelineWith(owner, ['Open']);

    const deal = await owner.deals.create({
      stageId: stages[0]?.id ?? '',
      name: 'Tagged',
      departmentIds: [middle.id, leaf.id],
    });

    await owner.teams.remove({ id: middle.id });

    const left = await owner.teams.list({});

    expect(left.find((team) => team.id === leaf.id)?.parentId).toBe(top.id);
    expect((await owner.deals.get({ id: deal.id })).departmentIds).toEqual([leaf.id]);
  });

  it('refuses ids that are not teams of the right kind', async () => {
    const owner = clientAs('org-t3');
    const branch = await owner.teams.create({ kind: 'branch', name: 'Shop' });
    const { stages } = await pipelineWith(owner, ['Open']);

    await expect(
      owner.deals.create({ stageId: stages[0]?.id ?? '', name: 'X', departmentIds: [branch.id] }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST', message: 'No such department' });
    await expect(owner.pos.create({ name: 'Till', departmentId: 'nope' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('only members of a private pipeline’s departments and branches see it', async () => {
    const owner = clientAs('org-t4');
    const board = await owner.boards.create({ name: 'Team' });

    const parent = await owner.teams.create({
      kind: 'department',
      name: 'Parent',
      supervisorId: 'head',
    });

    const team = await owner.teams.create({
      kind: 'department',
      name: 'Team',
      parentId: parent.id,
      memberIds: ['insider'],
    });

    const shop = await owner.teams.create({ kind: 'branch', name: 'Shop', memberIds: ['clerk'] });

    const hidden = await owner.pipelines.create({
      boardId: board.id,
      name: 'Secret',
      visibility: 'private',
      departmentIds: [team.id],
      branchIds: [shop.id],
    });

    for (const userId of ['insider', 'clerk', 'head']) {
      await expect(
        clientAs('org-t4', seller, userId).pipelines.get({ id: hidden.id }),
      ).resolves.toMatchObject({ name: 'Secret' });
    }

    await expect(
      clientAs('org-t4', seller, 'outsider').pipelines.get({ id: hidden.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
