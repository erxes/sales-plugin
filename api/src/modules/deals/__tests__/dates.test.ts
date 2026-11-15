import { describe, expect, it } from 'vite-plus/test';
import { clientAs, pipelineWith } from '#/test/client.ts';

describe('deal dates', () => {
  it('sets, keeps and clears a deal start and close date', async () => {
    const client = clientAs('org-d14');
    const { stages } = await pipelineWith(client, ['Open']);
    // What the date field sends: the picked day's local midnight, here in Ulaanbaatar (UTC+8).
    const closeDate = new Date('2026-11-13T16:00:00.000Z');
    const startDate = new Date('2026-11-01T16:00:00.000Z');

    const deal = await client.deals.create({
      stageId: stages[0]?.id ?? '',
      name: 'Dated',
      closeDate,
    });

    await expect(client.deals.get({ id: deal.id })).resolves.toMatchObject({
      closeDate,
      startDate: null,
    });

    await client.deals.update({ id: deal.id, startDate });
    await expect(client.deals.get({ id: deal.id })).resolves.toMatchObject({
      closeDate,
      startDate,
    });

    await client.deals.update({ id: deal.id, closeDate: null });
    await expect(client.deals.get({ id: deal.id })).resolves.toMatchObject({
      closeDate: null,
      startDate,
    });
  });
});
