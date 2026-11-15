import { describe, expect, it } from 'vite-plus/test';
import { permission } from '#/core.ts';
import { startApp } from '#/test/app.ts';
import { clientAs, listFilter } from '#/test/client.ts';

const seller = [permission('deal.view'), permission('deal.manage')];
const names = (items: { name: string }[]) => items.map((item) => item.name).toSorted();

/** A pipeline whose departments are a parent (supervised by `boss`) and a team under it. */
const teamPipeline = async (
  orgId: string,
  rule: { onlyOwnDeals?: boolean; onlyTeamDeals?: boolean },
) => {
  const owner = clientAs(orgId);

  const parent = await owner.teams.create({
    kind: 'department',
    name: 'Parent',
    supervisorId: 'boss',
  });

  const team = await owner.teams.create({
    kind: 'department',
    name: 'Team',
    parentId: parent.id,
    memberIds: ['ann', 'bob'],
  });

  const board = await owner.boards.create({ name: 'Board' });

  const pipeline = await owner.pipelines.create({
    boardId: board.id,
    name: 'Pipeline',
    departmentIds: [parent.id, team.id],
    ...rule,
    stages: [{ name: 'Open' }],
  });

  const { stages } = await owner.pipelines.get({ id: pipeline.id });
  const stageId = stages[0]?.id ?? '';

  for (const userId of ['ann', 'bob', 'eve']) {
    await clientAs(orgId, seller, userId).deals.create({ stageId, name: `${userId}'s` });
  }

  const sees = async (userId: string) =>
    names((await clientAs(orgId, seller, userId).deals.list({ pipelineId: pipeline.id })).items);

  return { owner, parent, team, stageId, sees };
};

describe('team visibility', () => {
  it('with only own deals, supervisors also see their departments’ deals', async () => {
    const { sees } = await teamPipeline('org-v1', { onlyOwnDeals: true });

    expect(await sees('ann')).toEqual(["ann's"]);
    expect(await sees('boss')).toEqual(["ann's", "bob's"]);
    expect(await sees('eve')).toEqual(["eve's"]);
  });

  it('with only team deals, colleagues see each other’s deals', async () => {
    const { sees } = await teamPipeline('org-v2', { onlyTeamDeals: true });

    expect(await sees('ann')).toEqual(["ann's", "bob's"]);
    expect(await sees('eve')).toEqual(["eve's"]);
  });

  it('hides a private stage from members outside its departments', async () => {
    const { owner, team, stageId } = await teamPipeline('org-v3', {});

    await owner.stages.update({ id: stageId, visibility: 'private', departmentIds: [team.id] });

    await expect(clientAs('org-v3', seller, 'ann').deals.list({ stageId })).resolves.toMatchObject({
      items: [{}, {}, {}],
    });
    await expect(clientAs('org-v3', seller, 'eve').deals.list({ stageId })).resolves.toMatchObject({
      items: [],
    });
  });

  it('filters deals by a department and the departments under it', async () => {
    const { owner, parent, team, stageId } = await teamPipeline('org-v4', {});

    await owner.deals.create({ stageId, name: 'Team deal', departmentIds: [team.id] });
    await owner.deals.create({ stageId, name: 'Parent deal', departmentIds: [parent.id] });

    // The filter bar's department rule.
    const inDepartment = (id: string) =>
      owner.deals.list({
        filter: listFilter([{ path: 'subject.departmentIds', op: 'in', value: [id] }]),
      });

    expect(names((await inDepartment(parent.id)).items)).toEqual(['Parent deal', 'Team deal']);
    expect(names((await inDepartment(team.id)).items)).toEqual(['Team deal']);
  });

  it('a POS order keeps the branch its POS had when it came in', async () => {
    const owner = clientAs('org-v5');
    const city = await owner.teams.create({ kind: 'branch', name: 'City' });
    const shop = await owner.teams.create({ kind: 'branch', name: 'Shop', parentId: city.id });
    const till = await owner.pos.create({ name: 'Till', branchId: shop.id });
    const app = await startApp();

    try {
      const pushed = await app.callPos(till.token, '/orders', {
        orders: [
          { id: 'o1', number: 'N1', createdAt: '2026-11-10T02:15:00Z', type: 'eat', lines: [] },
        ],
      });

      expect(pushed.status).toBe(200);
    } finally {
      app.close();
    }

    await owner.pos.update({ id: till.id, name: till.name, branchId: null });

    expect((await owner.posOrders.list({ branchId: city.id })).items).toMatchObject([
      { number: 'N1', branchId: shop.id },
    ]);
  });
});
