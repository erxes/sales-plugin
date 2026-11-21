import { describe, expect, it } from 'vite-plus/test';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { walletIn } from '../../__tests__/helpers.ts';
import { campaignIn } from './helpers.ts';

// Where deals earn: a campaign saves its points rules with it and shows them by name, beside the
// POS that earn it; the tier rules save on their own.

const refused = (message: string) => ({ code: 'BAD_REQUEST', message });

describe('where a campaign earns', () => {
  it('saves its deal rules with it, by name, and keeps a saved rule in its place', async () => {
    const client = clientAs('org-ru1');
    const { campaign } = await campaignIn(client);
    const { board, pipeline, stages } = await pipelineWith(client, ['New', 'Won', 'Lost']);
    const [, won = '', lost = ''] = stages.map((stage) => stage.id);

    const atWon = {
      reach: 'specific_stages' as const,
      boardId: board.id,
      pipelineId: pipeline.id,
      earnStageIds: [won],
      refundStageIds: [lost],
    };

    const saved = await client.scoreCampaigns.update({ ...campaign, dealRules: [atWon] });

    expect(saved.dealRules).toMatchObject([
      {
        ...atWon,
        campaignId: campaign.id,
        walletId: null,
        earnProbability: null,
        boardName: board.name,
        pipelineName: 'Pipeline',
        earnStageNames: ['Won'],
        refundStageNames: ['Lost'],
      },
    ]);

    const [first] = saved.dealRules;

    const everyBoard = {
      reach: 'every_board' as const,
      // What a wider reach doesn't use is dropped.
      boardId: board.id,
      earnStageIds: [won],
      earnProbability: 'won' as const,
    };

    const again = await client.scoreCampaigns.update({
      ...campaign,
      dealRules: [{ ...atWon, id: first?.id }, everyBoard],
    });

    expect(again.dealRules.map((rule) => [rule.id === first?.id, rule.reach])).toEqual([
      [true, 'specific_stages'],
      [false, 'every_board'],
    ]);
    expect(again.dealRules[1]).toMatchObject({ boardId: null, earnStageIds: [] });

    const { items } = await client.scoreCampaigns.list({});

    expect(items.find((item) => item.id === campaign.id)?.dealRules).toHaveLength(2);
    expect((await client.scoreCampaigns.update({ ...campaign, dealRules: [] })).dealRules).toEqual(
      [],
    );
  });

  it('refuses rules that name stages elsewhere, or reach one place twice', async () => {
    const client = clientAs('org-ru2');
    const { campaign } = await campaignIn(client);
    const { board, pipeline, stages } = await pipelineWith(client, ['New', 'Won', 'Lost']);
    const other = await pipelineWith(client, ['Open', 'Won']);
    const [, won = '', lost = ''] = stages.map((stage) => stage.id);

    const atWon = {
      reach: 'specific_stages' as const,
      boardId: board.id,
      pipelineId: pipeline.id,
      earnStageIds: [won],
    };

    const save = (dealRules: (typeof atWon & { refundStageIds?: string[] })[]) =>
      client.scoreCampaigns.update({ ...campaign, dealRules });

    await expect(
      save([{ ...atWon, earnStageIds: [other.stages[1]?.id ?? ''] }]),
    ).rejects.toMatchObject(refused('Choose stages of the rule’s pipeline'));

    await expect(save([{ ...atWon, boardId: other.board.id }])).rejects.toMatchObject(
      refused('Choose a pipeline of the rule’s board'),
    );

    await expect(save([atWon, { ...atWon, earnStageIds: [lost] }])).rejects.toMatchObject(
      refused('Two rules reach the same place; keep one of them'),
    );

    await expect(save([{ ...atWon, refundStageIds: [won] }])).rejects.toMatchObject(
      refused('A stage can’t both earn and give points back'),
    );

    expect((await client.scoreCampaigns.get({ id: campaign.id })).dealRules).toEqual([]);
  });

  it('names the POS that earn it', async () => {
    const client = clientAs('org-ru3');
    const { campaign } = await campaignIn(client);

    await client.pos.create({ name: 'Front till', earnCampaignId: campaign.id });

    expect(await client.scoreCampaigns.get({ id: campaign.id })).toMatchObject({
      posNames: ['Front till'],
      dealRules: [],
    });
  });
});

describe('tier rules', () => {
  it('save on their own, leaving campaigns’ rules alone', async () => {
    const client = clientAs('org-ru4');

    const { wallet, campaign } = await campaignIn(
      client,
      10,
      {},
      { tiers: [{ name: 'Silver' }, { name: 'Gold' }] },
    );

    const { board, pipeline, stages } = await pipelineWith(client, ['New', 'Won']);
    const won = stages[1]?.id ?? '';
    const place = { reach: 'specific_stages' as const, boardId: board.id, pipelineId: pipeline.id };

    await client.scoreCampaigns.update({
      ...campaign,
      dealRules: [{ ...place, earnStageIds: [won] }],
    });

    const tiers = await client.loyaltyDealRules.saveTiers({
      rules: [
        {
          ...place,
          earnStageIds: [won],
          walletId: wallet.id,
          bands: [{ tier: wallet.tiers[1]?.key ?? '', min: 10_000, max: null }],
        },
      ],
    });

    expect(tiers).toMatchObject([{ walletId: wallet.id, earnStageNames: ['Won'] }]);

    await client.loyaltyDealRules.saveTiers({ rules: [] });

    expect(await client.loyaltyDealRules.list()).toMatchObject([
      { campaignId: campaign.id, walletId: null },
    ]);
  });

  it('refuse a wallet whose tiers follow purchases over time', async () => {
    const client = clientAs('org-ru5');

    const wallet = await walletIn(client, {
      name: 'Status',
      tierMeasure: 'spent',
      tiers: [
        { name: 'Silver', threshold: 0 },
        { name: 'Gold', threshold: 1_000_000 },
      ],
    });

    await expect(
      client.loyaltyDealRules.saveTiers({
        rules: [
          {
            reach: 'every_board',
            earnProbability: 'won',
            walletId: wallet.id,
            bands: [{ tier: wallet.tiers[0]?.key ?? '', min: 0, max: null }],
          },
        ],
      }),
    ).rejects.toMatchObject(
      refused('"Status" tiers follow purchases over time, so deals and orders can’t set them'),
    );
  });
});
