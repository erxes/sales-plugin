import { describe, expect, it } from 'vite-plus/test';
import { permission } from '#/core.ts';
import { clientAs } from '#/test/client.ts';

const ORG = 'org-exit-rules';
const seller = [permission('deal.view'), permission('deal.manage')];
const manager = [...seller, permission('pipeline.manage')];

/** Open lets anyone move deals on; Won keeps them (only managers); Lost lets only `boss`. */
const gatedPipeline = async () => {
  const owner = clientAs(ORG);
  const board = await owner.boards.create({ name: 'Closed stays closed' });

  const pipeline = await owner.pipelines.create({
    boardId: board.id,
    name: 'Gated',
    stages: [
      { name: 'Open' },
      { name: 'Won', probability: 'won', exitRule: 'nobody' },
      { name: 'Lost', probability: 'lost', exitRule: 'members', exitMemberIds: ['boss'] },
    ],
  });

  const detail = await owner.pipelines.get({ id: pipeline.id });
  const [open, won, lost] = detail.stages.map((stage) => stage.id);

  return { owner, pipeline: detail, open: open ?? '', won: won ?? '', lost: lost ?? '' };
};

describe('moving deals on from a stage', () => {
  it('saves who may move deals on from each stage, and changes it', async () => {
    const { owner, pipeline } = await gatedPipeline();

    expect(
      pipeline.stages.map((stage) => [stage.name, stage.exitRule, stage.exitMemberIds]),
    ).toEqual([
      ['Open', 'anyone', []],
      ['Won', 'nobody', []],
      ['Lost', 'members', ['boss']],
    ]);

    const [open, won, lost] = pipeline.stages;

    await owner.pipelines.update({
      id: pipeline.id,
      name: pipeline.name,
      stages: [
        { id: open?.id, name: 'Open', canMoveMemberIds: ['ann'], canEditMemberIds: ['bob'] },
        {
          id: won?.id,
          name: 'Won',
          probability: 'won',
          exitRule: 'members',
          exitMemberIds: ['ann'],
        },
        { id: lost?.id, name: 'Lost', probability: 'lost' },
      ],
    });

    const saved = await owner.pipelines.get({ id: pipeline.id });

    expect(
      saved.stages.map((stage) => [
        stage.exitRule,
        stage.exitMemberIds,
        stage.canMoveMemberIds,
        stage.canEditMemberIds,
      ]),
    ).toEqual([
      ['anyone', [], ['ann'], ['bob']],
      ['members', ['ann'], [], []],
      ['anyone', [], [], []],
    ]);
    await expect(
      owner.stages.update({ id: won?.id ?? '', exitRule: 'nobody' }),
    ).resolves.toMatchObject({ exitRule: 'nobody', exitMemberIds: ['ann'] });
  });

  it('lets anyone move a deal on from a stage that allows it', async () => {
    const { open, lost } = await gatedPipeline();
    const ann = clientAs(ORG, seller, 'ann');
    const deal = await ann.deals.create({ stageId: open, name: 'Anyone' });

    await expect(ann.deals.move({ id: deal.id, stageId: lost })).resolves.toMatchObject({
      stageId: lost,
    });
  });

  it('lets only the listed members move a deal on, and pipeline managers', async () => {
    const { open, lost } = await gatedPipeline();
    const ann = clientAs(ORG, seller, 'ann');
    const deal = await ann.deals.create({ stageId: lost, name: 'Listed' });

    await expect(ann.deals.move({ id: deal.id, stageId: open })).rejects.toMatchObject({
      code: 'FORBIDDEN',
      message: 'Only some members may move deals on from Lost',
    });
    await expect(
      clientAs(ORG, seller, 'boss').deals.move({ id: deal.id, stageId: open }),
    ).resolves.toMatchObject({ stageId: open });

    await clientAs(ORG, seller, 'boss').deals.move({ id: deal.id, stageId: lost });
    await expect(
      clientAs(ORG, manager, 'max').deals.move({ id: deal.id, stageId: open }),
    ).resolves.toMatchObject({ stageId: open });
  });

  it('keeps a deal in a stage nobody may move it on from, but for pipeline managers', async () => {
    const { open, won, lost } = await gatedPipeline();
    const ann = clientAs(ORG, seller, 'ann');
    const deal = await ann.deals.create({ stageId: open, name: 'Closed' });
    const other = await ann.deals.create({ stageId: won, name: 'Also won' });

    await ann.deals.move({ id: deal.id, stageId: won });

    for (const userId of ['ann', 'boss']) {
      await expect(
        clientAs(ORG, seller, userId).deals.move({ id: deal.id, stageId: lost }),
      ).rejects.toMatchObject({
        code: 'FORBIDDEN',
        message: 'Only pipeline managers may move deals on from Won',
      });
    }

    // Reordering the stage's own cards is no move.
    await expect(
      ann.deals.move({ id: deal.id, stageId: won, beforeId: other.id }),
    ).resolves.toMatchObject({ stageId: won });
    await expect(
      clientAs(ORG, manager, 'max').deals.move({ id: deal.id, stageId: open }),
    ).resolves.toMatchObject({ stageId: open });

    const history = await ann.deals.stageHistory({ id: deal.id });

    expect(history.map((row) => [row.stageName, row.movedBy])).toEqual([
      ['Open', 'ann'],
      ['Won', 'ann'],
      ['Open', 'max'],
    ]);
  });
});
