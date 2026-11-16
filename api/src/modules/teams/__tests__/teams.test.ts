import { describe, expect, it } from 'vite-plus/test';
import { permission } from '#/core.ts';
import { resyncUnits } from '#/modules/teams/sync.ts';
import { clientAs, pipelineWith, unitIn } from '#/test/client.ts';
import { editUnit, removeUnit } from '#/test/fake-units.ts';

const seller = [permission('deal.view'), permission('deal.manage')];

describe('teams', () => {
  it('lists core’s departments and branches in a tree with their members', async () => {
    const owner = clientAs('org-t1');

    const sales = await unitIn('org-t1', {
      kind: 'department',
      name: 'Sales',
      supervisorId: 'boss',
    });

    const retail = await unitIn('org-t1', {
      kind: 'department',
      name: 'Retail',
      parentId: sales.id,
      memberIds: ['bob', 'ann', 'ann'],
    });

    await unitIn('org-t1', { kind: 'branch', name: 'Shop' });

    expect(await owner.teams.list({ kind: 'department' })).toMatchObject([
      { id: retail.id, parentId: sales.id, memberIds: ['ann', 'bob'] },
      { id: sales.id, parentId: null, supervisorId: 'boss', memberIds: [] },
    ]);

    editUnit('org-t1', retail.id, { memberIds: ['cid'] });
    await resyncUnits('org-t1');

    expect(await owner.teams.list({ kind: 'department' })).toMatchObject([
      { name: 'Retail', memberIds: ['cid'] },
      { name: 'Sales', memberIds: [] },
    ]);
    expect(await owner.teams.list({})).toHaveLength(3);
  });

  it('a team removed in core moves its teams up and leaves the records', async () => {
    const orgId = 'org-t2';
    const owner = clientAs(orgId);
    const top = await unitIn(orgId, { kind: 'department', name: 'Top' });
    const middle = await unitIn(orgId, { kind: 'department', name: 'Middle', parentId: top.id });
    const leaf = await unitIn(orgId, { kind: 'department', name: 'Leaf', parentId: middle.id });
    const { stages } = await pipelineWith(owner, ['Open']);

    const deal = await owner.deals.create({
      stageId: stages[0]?.id ?? '',
      name: 'Tagged',
      departmentIds: [middle.id, leaf.id],
    });

    removeUnit(orgId, middle.id);
    await resyncUnits(orgId);

    const left = await owner.teams.list({});

    expect(left.map((team) => team.id).toSorted()).toEqual([leaf.id, top.id].toSorted());
    expect(left.find((team) => team.id === leaf.id)?.parentId).toBe(top.id);
    expect((await owner.deals.get({ id: deal.id })).departmentIds).toEqual([leaf.id]);
  });

  it('refuses ids that are not teams of the right kind', async () => {
    const owner = clientAs('org-t3');
    const branch = await unitIn('org-t3', { kind: 'branch', name: 'Shop' });
    const { stages } = await pipelineWith(owner, ['Open']);

    await expect(
      owner.deals.create({ stageId: stages[0]?.id ?? '', name: 'X', departmentIds: [branch.id] }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST', message: 'No such department' });
    await expect(owner.pos.create({ name: 'Till', departmentId: 'nope' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('only members of a private pipeline’s departments and branches see it', async () => {
    const orgId = 'org-t4';
    const owner = clientAs(orgId);
    const board = await owner.boards.create({ name: 'Team' });

    const parent = await unitIn(orgId, {
      kind: 'department',
      name: 'Parent',
      supervisorId: 'head',
    });

    const team = await unitIn(orgId, {
      kind: 'department',
      name: 'Team',
      parentId: parent.id,
      memberIds: ['insider'],
    });

    const shop = await unitIn(orgId, { kind: 'branch', name: 'Shop', memberIds: ['clerk'] });

    const hidden = await owner.pipelines.create({
      boardId: board.id,
      name: 'Secret',
      visibility: 'private',
      departmentIds: [team.id],
      branchIds: [shop.id],
    });

    for (const userId of ['insider', 'clerk', 'head']) {
      await expect(
        clientAs(orgId, seller, userId).pipelines.get({ id: hidden.id }),
      ).resolves.toMatchObject({ name: 'Secret' });
    }

    await expect(
      clientAs(orgId, seller, 'outsider').pipelines.get({ id: hidden.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
