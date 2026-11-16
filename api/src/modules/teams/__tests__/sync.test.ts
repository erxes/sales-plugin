import type * as Sdk from '@erxes/plugin-sdk';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { teamMembers, teams } from '#/db/schema/teams.ts';
import { resyncUnits } from '#/modules/teams/sync.ts';
import { startApp } from '#/test/app.ts';
import { clientAs, pipelineWith, unitIn } from '#/test/client.ts';
import { addUnit, editUnit, removeUnit, unitImports } from '#/test/fake-units.ts';

// Core signs events and jobs; here the token `core` stands for a valid signature.
vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();
  const contract = await import('@erxes/core-contract');

  return {
    ...sdk,
    verifyCoreEvent: async (authorization: string | undefined | null, body: string) => {
      if (authorization !== 'Bearer core') throw new Error('invalid signature');

      return sdk.DeliveredEvent.parse(JSON.parse(body));
    },
    verifyCoreJob: async (authorization: string | undefined | null, body: string) => {
      if (authorization !== 'Bearer core') throw new Error('invalid signature');

      return contract.PluginJobDelivery.parse(JSON.parse(body));
    },
  };
});

const app = await startApp();

afterAll(app.close);

const post = (path: string, body: unknown, authorization = 'Bearer core') =>
  fetch(`${app.url}/api${path}`, {
    method: 'POST',
    headers: { authorization, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

/** A `core.unit.*` event as core delivers it to `/api/events`. */
const unitEvent = (orgId: string, type: string, unitId: string) => {
  const at = new Date().toISOString();

  return {
    id: crypto.randomUUID(),
    type,
    organizationId: orgId,
    createdAt: at,
    data: {
      id: crypto.randomUUID(),
      source: 'core',
      type,
      version: 1,
      subjectType: null,
      subjectId: null,
      entityType: 'core.unit',
      entityId: unitId,
      actorType: 'user',
      actorId: 'admin',
      payload: { kind: 'branch', changed: ['name'] },
      summary: null,
      link: null,
      occurredAt: at,
      createdAt: at,
    },
  };
};

const names = async (orgId: string) =>
  (await clientAs(orgId).teams.list({})).map((team) => team.name);

/** Teams sales had before core kept them: made in sales, or imported from old erxes. */
const ownTeams = (
  orgId: string,
  rows: {
    id: string;
    kind: 'branch' | 'department';
    name: string;
    code?: string;
    parentId?: string;
  }[],
  members: { teamId: string; userId: string }[] = [],
) =>
  withOrg(orgId, async (tx) => {
    await tx.insert(teams).values(rows.map((row) => ({ ...row, orgId })));

    if (members.length) {
      await tx.insert(teamMembers).values(members.map((member) => ({ ...member, orgId })));
    }
  });

describe('the copy of core’s branches and departments', () => {
  it('adds, changes and removes what core did, and takes removed ones off records', async () => {
    const orgId = 'org-sync1';
    const owner = clientAs(orgId);
    const city = await unitIn(orgId, { kind: 'branch', name: 'City', supervisorId: 'boss' });
    const shop = await unitIn(orgId, { kind: 'branch', name: 'Shop', memberIds: ['ann'] });
    const { board } = await pipelineWith(owner, ['Open']);

    const pipeline = await owner.pipelines.create({
      boardId: board.id,
      name: 'Shops',
      branchIds: [city.id, shop.id],
    });

    editUnit(orgId, shop.id, { name: 'Corner shop', parentId: city.id, memberIds: ['bob'] });
    removeUnit(orgId, city.id);
    addUnit(orgId, { kind: 'department', name: 'Sales', code: 'S1', memberIds: ['ann'] });
    await resyncUnits(orgId);

    expect(await owner.teams.list({})).toMatchObject([
      { name: 'Corner shop', kind: 'branch', parentId: null, memberIds: ['bob'] },
      { name: 'Sales', kind: 'department', code: 'S1', memberIds: ['ann'] },
    ]);
    expect((await owner.pipelines.get({ id: pipeline.id })).branchIds).toEqual([shop.id]);

    // Nothing changed in core: the copy stays as it is.
    const before = await owner.teams.list({});

    await resyncUnits(orgId);

    expect(await owner.teams.list({})).toEqual(before);
  });

  it('follows core’s unit events and the sync job', async () => {
    const orgId = 'org-sync2';
    const unit = addUnit(orgId, { kind: 'branch', name: 'Airport' });

    expect((await post('/events', unitEvent(orgId, 'core.unit.created', unit.id))).status).toBe(
      204,
    );
    expect(await names(orgId)).toEqual(['Airport']);

    const renamed = addUnit(orgId, { kind: 'branch', name: 'Harbour' });

    expect(
      (await post('/events', unitEvent(orgId, 'core.unit.updated', renamed.id), 'Bearer forged'))
        .status,
    ).toBe(401);
    expect(await names(orgId)).toEqual(['Airport']);

    const job = { jobId: 'j1', orgId, name: 'units.sync', attempt: 1, payload: {} };

    expect((await post('/jobs/units.sync', job)).status).toBe(204);
    expect(await names(orgId)).toEqual(['Airport', 'Harbour']);
    expect((await post('/jobs/units.other', { ...job, name: 'units.other' })).status).toBe(404);
  });

  it('sends sales’ own teams to core once, and points records at the units they merged into', async () => {
    const orgId = 'org-sync3';
    const owner = clientAs(orgId);
    const sales = addUnit(orgId, { kind: 'department', name: 'Sales', code: 'SALES' });

    await ownTeams(
      orgId,
      [
        { id: 'old-sales', kind: 'department', name: 'Sales team', code: 'sales' },
        { id: 'old-retail', kind: 'department', name: 'Retail', parentId: 'old-sales' },
        { id: 'old-shop', kind: 'branch', name: 'Shop' },
        // No code: merges by kind, name and parent.
        { id: 'old-sales-2', kind: 'department', name: 'sales' },
      ],
      [
        { teamId: 'old-sales', userId: 'ann' },
        { teamId: 'old-shop', userId: 'bob' },
      ],
    );

    const { board, stages } = await pipelineWith(owner, ['Open', 'Packed']);

    const pipeline = await owner.pipelines.create({
      boardId: board.id,
      name: 'Teams',
      departmentIds: ['old-retail', 'old-sales'],
      branchIds: ['old-shop'],
    });

    const deal = await owner.deals.create({
      stageId: stages[0]?.id ?? '',
      name: 'Tagged',
      departmentIds: ['old-sales', 'old-sales-2'],
    });

    const till = await owner.pos.create({
      name: 'Till',
      departmentId: 'old-sales',
      branchId: 'old-shop',
    });

    await owner.places.save({
      stageId: stages[1]?.id ?? '',
      places: [{ departmentId: 'old-sales', branchId: 'old-shop' }],
      print: { groups: [{ departmentId: 'old-sales', branchId: null }] },
    });

    await resyncUnits(orgId);

    expect(unitImports(orgId)).toHaveLength(1);
    expect(await owner.teams.list({})).toMatchObject([
      { id: 'old-retail', parentId: sales.id },
      { id: sales.id, memberIds: ['ann'] },
      { id: 'old-shop', memberIds: ['bob'] },
    ]);
    expect((await owner.pipelines.get({ id: pipeline.id })).departmentIds).toEqual([
      'old-retail',
      sales.id,
    ]);
    expect((await owner.deals.get({ id: deal.id })).departmentIds).toEqual([sales.id]);
    expect(await owner.pos.get({ id: till.id })).toMatchObject({
      departmentId: sales.id,
      branchId: 'old-shop',
    });
    expect(await owner.places.list()).toMatchObject([
      {
        places: [{ departmentId: sales.id, branchId: 'old-shop' }],
        print: { groups: [{ departmentId: sales.id, branchId: null }] },
      },
    ]);

    await resyncUnits(orgId);

    expect(unitImports(orgId)).toHaveLength(1);
  });

  it('sends teams the import brought later before it copies core again', async () => {
    const orgId = 'org-sync4';

    await unitIn(orgId, { kind: 'branch', name: 'Shop' });
    await ownTeams(orgId, [{ id: 'imported', kind: 'branch', name: 'Imported' }]);
    // What scripts/import-mongo.ts does with the teams it copies.
    await withOrg(orgId, (tx) => tx.execute(sql`delete from sales_unit_sync`));
    await resyncUnits(orgId);

    expect(await names(orgId)).toEqual(['Imported', 'Shop']);
    expect(unitImports(orgId).map((sent) => sent.map((unit) => unit.name).toSorted())).toEqual([
      ['Imported', 'Shop'],
    ]);
  });
});
