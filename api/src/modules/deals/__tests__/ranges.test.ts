import { describe, expect, it } from 'vite-plus/test';
import { clientAs, pipelineWith } from '#/test/client.ts';

const names = (page: { items: { name: string }[] }) =>
  page.items.map((deal) => deal.name).toSorted((a, b) => a.localeCompare(b));

describe('deals by creator, number and date ranges (accounting’s check of synced deals)', () => {
  it('narrows by who created them and by a part of the number', async () => {
    const ann = clientAs('org-dr1', undefined, 'ann');
    const bob = clientAs('org-dr1', undefined, 'bob');
    const { stages } = await pipelineWith(ann, ['Open']);
    const stageId = stages[0]?.id ?? '';

    const mine = await ann.deals.create({ stageId, name: 'Ann’s' });

    await bob.deals.create({ stageId, name: 'Bob’s' });

    expect(names(await ann.deals.list({ createdBy: ['ann'] }))).toEqual(['Ann’s']);
    expect(names(await ann.deals.list({ createdBy: ['ann', 'bob'] }))).toEqual(['Ann’s', 'Bob’s']);
    expect(names(await ann.deals.list({ number: (mine.number ?? '').slice(-2) }))).toContain(
      'Ann’s',
    );
    expect(names(await ann.deals.list({ number: 'no such number' }))).toEqual([]);
  });

  it('takes either end of the close, created and stage-change ranges, both ends counting', async () => {
    const client = clientAs('org-dr2');
    const { stages } = await pipelineWith(client, ['Open', 'Won']);
    const [open, won] = stages;
    const before = new Date(Date.now() - 60_000);

    await client.deals.create({
      stageId: open?.id ?? '',
      name: 'November',
      closeDate: new Date('2026-11-10T00:00:00Z'),
    });

    const moved = await client.deals.create({
      stageId: open?.id ?? '',
      name: 'December',
      closeDate: new Date('2026-12-10T00:00:00Z'),
    });

    const close = (closeFrom?: Date, closeTo?: Date) =>
      client.deals.list({ closeFrom, closeTo }).then(names);

    expect(await close(new Date('2026-12-01T00:00:00Z'))).toEqual(['December']);
    expect(await close(undefined, new Date('2026-11-10T00:00:00Z'))).toEqual(['November']);
    expect(await close(new Date('2026-11-01T00:00:00Z'), new Date('2026-12-31T00:00:00Z'))).toEqual(
      ['December', 'November'],
    );

    expect(names(await client.deals.list({ createdFrom: before }))).toEqual([
      'December',
      'November',
    ]);
    expect(names(await client.deals.list({ createdTo: before }))).toEqual([]);

    // The database's clock stamps the move: the ranges are read from what it wrote.
    const after = await client.deals.move({ id: moved.id, stageId: won?.id ?? '' });

    expect(names(await client.deals.list({ stageChangedFrom: after.stageChangedAt }))).toEqual([
      'December',
    ]);
    expect(
      names(
        await client.deals.list({
          stageChangedTo: new Date(after.stageChangedAt.getTime() - 1),
        }),
      ),
    ).toEqual(['November']);
  });

  it('lists archived deals beside the others when asked', async () => {
    const client = clientAs('org-dr3');
    const { stages } = await pipelineWith(client, ['Open']);
    const stageId = stages[0]?.id ?? '';
    const old = await client.deals.create({ stageId, name: 'Old' });

    await client.deals.create({ stageId, name: 'Current' });
    await client.deals.archive({ id: old.id });

    expect(names(await client.deals.list({}))).toEqual(['Current']);
    expect(names(await client.deals.list({ withArchived: true }))).toEqual(['Current', 'Old']);
    await expect(client.deals.totals({ withArchived: true })).resolves.toMatchObject([
      { deals: 2 },
    ]);
  });
});
