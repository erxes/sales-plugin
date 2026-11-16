import { describe, expect, it } from 'vite-plus/test';
import { permission } from '#/core.ts';
import { clientAs, pipelineWith } from '#/test/client.ts';

describe('deal time tracking, timeline and spreadsheets', () => {
  it('runs the time tracker on the server clock and takes a correction', async () => {
    const client = clientAs('org-tt1');
    const { stages } = await pipelineWith(client, ['Open']);
    const deal = await client.deals.create({ stageId: stages[0]?.id ?? '', name: 'Fit-out' });

    const started = await client.deals.trackTime({ id: deal.id, action: 'start' });

    expect(started.timeTrack).toMatchObject({ status: 'started', spentSeconds: 0 });
    expect(started.timeTrack?.startedAt).toEqual(expect.any(String));

    // Starting again keeps the run going.
    const again = await client.deals.trackTime({ id: deal.id, action: 'start' });

    expect(again.timeTrack?.startedAt).toBe(started.timeTrack?.startedAt);

    const paused = await client.deals.trackTime({ id: deal.id, action: 'pause' });

    expect(paused.timeTrack).toMatchObject({ status: 'paused', startedAt: null });

    const corrected = await client.deals.trackTime({ id: deal.id, spentSeconds: 3600 });

    expect(corrected.timeTrack).toMatchObject({ status: 'paused', spentSeconds: 3600 });

    await client.deals.trackTime({ id: deal.id, action: 'start' });

    const done = await client.deals.trackTime({ id: deal.id, action: 'complete' });

    expect(done.timeTrack).toMatchObject({ status: 'completed', startedAt: null });
    expect(done.timeTrack?.spentSeconds).toBeGreaterThanOrEqual(3600);

    await expect(
      clientAs('org-tt1', [permission('deal.view')]).deals.trackTime({
        id: deal.id,
        action: 'start',
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      clientAs('org-tt-other').deals.trackTime({ id: deal.id, action: 'start' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('lists the timeline by start date and saves dragged dates and dependencies', async () => {
    const client = clientAs('org-tt2');
    const { pipeline, stages } = await pipelineWith(client, ['Open']);
    const stageId = stages[0]?.id ?? '';

    const design = await client.deals.create({
      stageId,
      name: 'Design',
      startDate: new Date('2026-03-01'),
      closeDate: new Date('2026-03-10'),
    });

    const build = await client.deals.create({ stageId, name: 'Build' });

    expect(
      (await client.deals.timeline({ pipelineId: pipeline.id })).data.map((deal) => deal.name),
    ).toEqual(['Design', 'Build']);

    await client.deals.saveTimeline({
      items: [
        {
          id: build.id,
          startDate: new Date('2026-03-11'),
          closeDate: new Date('2026-03-20'),
          dependsOn: [design.id],
        },
      ],
    });

    const { data } = await client.deals.timeline({ pipelineId: pipeline.id });

    expect(data[1]).toMatchObject({ name: 'Build', relations: [{ dealId: design.id }] });
    expect(data[1]?.startDate).toEqual(new Date('2026-03-11'));

    await expect(
      client.deals.saveTimeline({
        items: [{ id: build.id, startDate: null, closeDate: null, dependsOn: [build.id] }],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      client.deals.saveTimeline({
        items: [
          { id: build.id, startDate: new Date('2026-04-02'), closeDate: new Date('2026-04-01') },
        ],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      clientAs('org-tt-other').deals.saveTimeline({
        items: [{ id: build.id, startDate: null, closeDate: null }],
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('imports rows into stages by name, adds customers and reports the bad rows', async () => {
    const client = clientAs('org-tt3');
    const { pipeline } = await pipelineWith(client, ['Lead', 'Offer']);

    const result = await client.deals.import({
      pipelineId: pipeline.id,
      rows: [
        { line: 2, name: 'Shop fit', stageName: 'offer', customerEmail: 'buyer@example.com' },
        { line: 3, name: 'Kiosk' },
        { line: 4, name: 'Nowhere', stageName: 'Won' },
        {
          line: 5,
          name: 'Backwards',
          startDate: new Date('2026-05-02'),
          closeDate: new Date('2026-05-01'),
        },
      ],
    });

    expect(result).toEqual({
      created: 2,
      errors: [
        { line: 4, message: 'No stage named "Won"' },
        { line: 5, message: 'The start is after the close date' },
      ],
    });

    const exported = await client.deals.export({ pipelineId: pipeline.id });
    const byName = new Map(exported.items.map((deal) => [deal.name, deal]));

    expect(byName.get('Shop fit')).toMatchObject({ stageName: 'Offer' });
    expect(byName.get('Shop fit')?.customerId).toEqual(expect.any(String));
    expect(byName.get('Kiosk')).toMatchObject({ stageName: 'Lead', customerId: null });

    const viewer = clientAs('org-tt3', [permission('deal.view')]);

    await expect(viewer.deals.export({ pipelineId: pipeline.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(
      viewer.deals.import({ pipelineId: pipeline.id, rows: [{ line: 2, name: 'X' }] }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      clientAs('org-tt-other').deals.import({
        pipelineId: pipeline.id,
        rows: [{ line: 2, name: 'X' }],
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
