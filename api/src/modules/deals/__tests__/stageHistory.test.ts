import { describe, expect, it } from 'vite-plus/test';
import { permission } from '#/core.ts';
import { clientAs, pipelineWith } from '#/test/client.ts';

const ORG = 'org-stage-history';
const seller = [permission('deal.view'), permission('deal.manage')];

describe("a deal's stage history", () => {
  it('records the stage a deal is made in and each stage it enters, oldest first', async () => {
    const owner = clientAs(ORG);
    const ann = clientAs(ORG, seller, 'ann');
    const { pipeline, stages } = await pipelineWith(owner, ['New', 'Offer', 'Won']);
    const [fresh, offer, won] = stages.map((stage) => stage.id);
    const deal = await ann.deals.create({ stageId: fresh ?? '', name: 'Laptops' });
    const other = await ann.deals.create({ stageId: offer ?? '', name: 'Desks' });

    await ann.deals.move({ id: deal.id, stageId: offer ?? '' });
    // A reorder in the same stage is no move.
    await ann.deals.move({ id: deal.id, stageId: offer ?? '', beforeId: other.id });
    await owner.deals.move({ id: deal.id, stageId: won ?? '' });
    await ann.deals.move({ id: deal.id, stageId: offer ?? '' });

    const history = await ann.deals.stageHistory({ id: deal.id });

    expect(
      history.map((row) => [row.fromStageName, row.stageName, row.probability, row.movedBy]),
    ).toEqual([
      [null, 'New', '10', 'ann'],
      ['New', 'Offer', '10', 'ann'],
      ['Offer', 'Won', 'won', `user-${ORG}`],
      ['Won', 'Offer', '10', 'ann'],
    ]);
    expect(history[0]).toMatchObject({
      dealId: deal.id,
      fromStageId: null,
      stageId: fresh,
      pipelineId: pipeline.id,
      pipelineName: pipeline.name,
    });
    expect(history.at(-1)).toMatchObject({ fromStageId: won, stageId: offer });

    const moved = await ann.deals.get({ id: deal.id });

    // The last entry is when the deal came to the stage it is in.
    expect(history.at(-1)?.createdAt).toEqual(moved.stageChangedAt);
  });

  it("starts a copy's history where the copy is made, and an imported deal's too", async () => {
    const owner = clientAs(ORG);
    const ann = clientAs(ORG, seller, 'ann');
    const { pipeline, stages } = await pipelineWith(owner, ['New', 'Won']);
    const [fresh, won] = stages.map((stage) => stage.id);
    const deal = await owner.deals.create({ stageId: fresh ?? '', name: 'Chairs' });

    await owner.deals.move({ id: deal.id, stageId: won ?? '' });

    const copy = await ann.deals.copy({ id: deal.id });

    expect(copy).toMatchObject({ stageId: won, initialStageId: won });
    await expect(ann.deals.stageHistory({ id: copy.id })).resolves.toMatchObject([
      { fromStageId: null, stageId: won, stageName: 'Won', probability: 'won', movedBy: 'ann' },
    ]);
    await expect(ann.deals.stageHistory({ id: deal.id })).resolves.toHaveLength(2);

    const importer = clientAs(ORG, [permission('deal.view'), permission('deal.import')], 'ivy');

    await importer.deals.import({
      pipelineId: pipeline.id,
      rows: [{ line: 2, name: 'Tables', stageName: 'won' }],
    });

    const imported = await owner.deals.list({ pipelineId: pipeline.id, search: 'Tables' });

    await expect(
      owner.deals.stageHistory({ id: imported.items[0]?.id ?? '' }),
    ).resolves.toMatchObject([{ fromStageId: null, stageName: 'Won', movedBy: 'ivy' }]);
  });

  it('shows the history only to who may see the deal', async () => {
    const owner = clientAs(ORG);
    const board = await owner.boards.create({ name: 'Own deals' });

    const pipeline = await owner.pipelines.create({
      boardId: board.id,
      name: 'Own only',
      onlyOwnDeals: true,
      stages: [{ name: 'Open' }],
    });

    const [open] = (await owner.pipelines.get({ id: pipeline.id })).stages;

    const deal = await clientAs(ORG, seller, 'ann').deals.create({
      stageId: open?.id ?? '',
      name: "Ann's",
    });

    await expect(owner.deals.stageHistory({ id: deal.id })).resolves.toHaveLength(1);
    await expect(
      clientAs(ORG, seller, 'bob').deals.stageHistory({ id: deal.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      clientAs('org-stage-history-other').deals.stageHistory({ id: deal.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      clientAs(ORG, [permission('deal.manage')], 'ann').deals.stageHistory({ id: deal.id }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
