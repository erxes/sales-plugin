import { describe, expect, it } from 'vite-plus/test';
import { clientAs, pipelineWith } from '#/test/client.ts';

type Client = ReturnType<typeof clientAs>;

const setUp = async (orgId: string, names: string[]) => {
  const client = clientAs(orgId);
  const { stages } = await pipelineWith(client, ['Open', 'Next']);
  const [open = '', next = ''] = stages.map((stage) => stage.id);

  const ids = new Map<string, string>();

  await names.reduce(async (done, name) => {
    await done;
    ids.set(name, (await client.deals.create({ stageId: open, name })).id);
  }, Promise.resolve());

  return { client, open, next, id: (name: string) => ids.get(name) ?? '' };
};

const column = async (client: Client, stageId: string) =>
  (await client.deals.list({ stageId, limit: 100 })).items;

const names = async (client: Client, stageId: string) =>
  (await column(client, stageId)).map((deal) => deal.name);

describe('deal order', () => {
  it('puts a deal before another, or last, in its stage or the next one', async () => {
    const { client, open, next, id } = await setUp('org-r1', ['a', 'b', 'c']);

    await client.deals.move({ id: id('c'), stageId: open, beforeId: id('a') });
    expect(await names(client, open)).toEqual(['c', 'a', 'b']);

    await client.deals.move({ id: id('c'), stageId: open, beforeId: id('b') });
    expect(await names(client, open)).toEqual(['a', 'c', 'b']);

    await client.deals.move({ id: id('a'), stageId: open });
    expect(await names(client, open)).toEqual(['c', 'b', 'a']);

    await client.deals.move({ id: id('b'), stageId: next });
    await client.deals.move({ id: id('a'), stageId: next, beforeId: id('b') });
    expect(await names(client, next)).toEqual(['a', 'b']);
    expect(await names(client, open)).toEqual(['c']);
  });

  it('renumbers the stage once deals dropped at one spot leave no room between them', async () => {
    // The gap halves with each drop and falls under the minimum at the 20th.
    const dropped = Array.from({ length: 24 }, (_, index) => `x${index}`);
    const { client, open, id } = await setUp('org-r2', ['a', 'b', ...dropped]);

    // Each lands just above `b`, halving the gap there every time.
    await dropped.reduce(async (done, name) => {
      await done;
      await client.deals.move({ id: id(name), stageId: open, beforeId: id('b') });
    }, Promise.resolve());

    const deals = await column(client, open);

    expect(deals.map((deal) => deal.name)).toEqual(['a', ...dropped, 'b']);
    expect(new Set(deals.map((deal) => deal.order)).size).toBe(deals.length);
    expect(deals.some((deal) => Number.isInteger(deal.order) && deal.order > 2)).toBe(true);
  });

  it('gives deals dropped at the same spot at once an order each', async () => {
    const movers = ['m1', 'm2', 'm3', 'm4', 'm5'];
    const { client, open, next, id } = await setUp('org-r3', movers);
    const target = await client.deals.create({ stageId: next, name: 'target' });

    await Promise.all(
      movers.map((name) => client.deals.move({ id: id(name), stageId: next, beforeId: target.id })),
    );

    const deals = await column(client, next);

    expect(deals.at(-1)?.name).toBe('target');
    expect(new Set(deals.map((deal) => deal.order)).size).toBe(6);
    expect(await names(client, open)).toEqual([]);
  });

  it('refuses a spot in another stage or before the deal itself', async () => {
    const { client, open, next, id } = await setUp('org-r4', ['a', 'b']);

    await expect(
      client.deals.move({ id: id('a'), stageId: next, beforeId: id('b') }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      client.deals.move({ id: id('a'), stageId: open, beforeId: id('a') }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(await names(client, open)).toEqual(['a', 'b']);
  });
});
