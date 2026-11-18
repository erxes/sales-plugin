import { describe, expect, it } from 'vite-plus/test';
import { permission } from '#/core.ts';
import { clientAs, pipelineWith } from '#/test/client.ts';

describe('boards, pipelines and stages', () => {
  it('creates a board with a pipeline and its stages in order', async () => {
    const client = clientAs('org-p1');
    const { board, pipeline, stages } = await pipelineWith(client, ['Lead', 'Offer', 'Won']);

    expect(stages.map((stage) => [stage.name, stage.order])).toEqual([
      ['Lead', 0],
      ['Offer', 1],
      ['Won', 2],
    ]);

    const boards = await client.boards.list({});

    expect(boards.find((one) => one.id === board.id)?.pipelines).toEqual([
      { id: pipeline.id, boardId: board.id, name: 'Pipeline' },
    ]);
  });

  it('colours new stages by place and outcome, and keeps a chosen colour', async () => {
    const client = clientAs('org-p10');
    const { pipeline, stages } = await pipelineWith(client, ['Lead', 'Offer', 'Won']);

    expect(stages.map((stage) => stage.color)).toEqual(['#3b82f6', '#8b5cf6', '#10b981']);

    const [lead, offer, won] = stages;

    await client.pipelines.update({
      id: pipeline.id,
      name: 'Pipeline',
      stages: [
        { id: lead?.id, name: 'Lead', color: '#dc2626' },
        { id: offer?.id, name: 'Offer' },
        { id: won?.id, name: 'Won', probability: 'won' },
        { name: 'Lost', probability: 'lost' },
      ],
    });

    const after = await client.pipelines.get({ id: pipeline.id });

    expect(after.stages.map((stage) => stage.color)).toEqual([
      '#dc2626',
      '#8b5cf6',
      '#10b981',
      '#94a3b8',
    ]);
  });

  it('reorders boards and stages as dragged', async () => {
    const client = clientAs('org-p9');
    const first = await client.boards.create({ name: 'First' });
    const second = await client.boards.create({ name: 'Second' });
    const { pipeline, stages } = await pipelineWith(client, ['A', 'B']);

    await client.boards.reorder({ ids: [second.id, first.id] });
    await client.stages.reorder({ ids: stages.map((stage) => stage.id).toReversed() });

    const boards = await client.boards.list({});

    expect(boards.slice(0, 2).map((board) => board.name)).toEqual(['Second', 'First']);
    await expect(client.stages.list({ pipelineId: pipeline.id })).resolves.toMatchObject([
      { name: 'B' },
      { name: 'A' },
    ]);
  });

  it('updates stages: renames, reorders, adds and removes empty ones', async () => {
    const client = clientAs('org-p2');
    const { board, pipeline, stages } = await pipelineWith(client, ['A', 'B', 'C']);
    const [a, b] = stages;

    await client.pipelines.update({
      id: pipeline.id,
      name: 'Renamed',
      stages: [{ id: b?.id, name: 'B' }, { id: a?.id, name: 'A2' }, { name: 'D' }],
    });

    const after = await client.pipelines.get({ id: pipeline.id });

    expect(after.name).toBe('Renamed');
    expect(after.stages.map((stage) => stage.name)).toEqual(['B', 'A2', 'D']);
    expect(after.boardId).toBe(board.id);
  });

  it('refuses a stage edit that changes nothing', async () => {
    const { stages } = await pipelineWith(clientAs('org-p3'));

    await expect(
      clientAs('org-p3').stages.update({ id: stages[0]?.id ?? '' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('refuses to remove a stage, pipeline or board that has deals', async () => {
    const client = clientAs('org-p3');
    const { board, pipeline, stages } = await pipelineWith(client, ['Open']);
    const [open] = stages;

    if (!open) throw new Error('no stage');

    await client.deals.create({ stageId: open.id, name: 'Keeps it' });

    await expect(
      client.pipelines.update({ id: pipeline.id, name: 'P', stages: [] }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(client.stages.remove({ id: open.id })).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(client.pipelines.remove({ id: pipeline.id })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await expect(client.boards.remove({ id: board.id })).rejects.toMatchObject({
      code: 'BOARD_HAS_DEALS',
    });
    const archived = await client.boards.archive({ id: board.id });

    expect(archived.archivedAt).toBeInstanceOf(Date);
  });

  it('hides private pipelines from members who are not in them', async () => {
    const owner = clientAs('org-p4');
    const board = await owner.boards.create({ name: 'Team' });

    const hidden = await owner.pipelines.create({
      boardId: board.id,
      name: 'Secret',
      visibility: 'private',
      memberIds: ['insider'],
    });

    const seller = [permission('deal.view'), permission('deal.manage')];
    const outsider = clientAs('org-p4', seller, 'outsider');
    const insider = clientAs('org-p4', seller, 'insider');

    await expect(outsider.pipelines.get({ id: hidden.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(outsider.pipelines.list({ boardId: board.id })).resolves.toEqual([]);
    await expect(insider.pipelines.get({ id: hidden.id })).resolves.toMatchObject({
      name: 'Secret',
    });
  });

  it('copies a pipeline with its stages and labels to another board', async () => {
    const client = clientAs('org-p5');
    const { pipeline } = await pipelineWith(client, ['One', 'Two']);
    const target = await client.boards.create({ name: 'Target' });

    await client.labels.create({ pipelineId: pipeline.id, name: 'Hot', color: '#ff0000' });

    const copy = await client.pipelines.copy({ id: pipeline.id, boardId: target.id });
    const detail = await client.pipelines.get({ id: copy.id });

    expect(detail).toMatchObject({ boardId: target.id, name: 'Pipeline copy' });
    expect(detail.stages.map((stage) => stage.name)).toEqual(['One', 'Two']);
    expect(detail.labels.map((label) => label.name)).toEqual(['Hot']);
  });

  it('keeps labels unique per pipeline and takes a removed label off deals', async () => {
    const client = clientAs('org-p6');
    const { pipeline, stages } = await pipelineWith(client, ['Open']);

    const label = await client.labels.create({
      pipelineId: pipeline.id,
      name: 'VIP',
      color: '#00ff00',
    });

    await expect(
      client.labels.create({ pipelineId: pipeline.id, name: 'vip', color: '#00ff00' }),
    ).rejects.toMatchObject({ code: 'LABEL_TAKEN' });

    const deal = await client.deals.create({
      stageId: stages[0]?.id ?? '',
      name: 'Labelled',
      labelIds: [label.id, 'not-a-label'],
    });

    expect(deal.labelIds).toEqual([label.id]);

    await client.labels.remove({ id: label.id });
    await expect(client.deals.get({ id: deal.id })).resolves.toMatchObject({ labelIds: [] });
  });

  it('tells the UI which sales permissions the member holds', async () => {
    await expect(
      clientAs('org-p10', [permission('deal.view'), 'contacts.view']).me(),
    ).resolves.toEqual({
      userId: 'user-org-p10',
      permissions: [permission('deal.view')],
      canChange: true,
    });
  });

  it('shows another organisation nothing and refuses members without the permission', async () => {
    const { board, pipeline } = await pipelineWith(clientAs('org-p7'));
    const other = clientAs('org-p8');

    await expect(other.boards.list({})).resolves.toEqual([]);
    await expect(other.pipelines.get({ id: pipeline.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(other.boards.update({ id: board.id, name: 'Mine' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    const viewer = clientAs('org-p7', [permission('deal.view')]);

    await expect(viewer.boards.create({ name: 'No' })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(
      viewer.pipelines.update({ id: pipeline.id, name: 'No', stages: [] }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
