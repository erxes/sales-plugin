import { describe, expect, it } from 'vite-plus/test';
import { clientAs, listFilter, pipelineWith, unitIn } from '#/test/client.ts';

const names = (page: { items: { name: string }[] }) =>
  page.items.map((deal) => deal.name).toSorted((a, b) => a.localeCompare(b));

describe("the deals' filter bar", () => {
  it('narrows by members, with `me` the member asking', async () => {
    const ann = clientAs('org-df1', undefined, 'ann');
    const { pipeline, stages } = await pipelineWith(ann, ['Open']);
    const stageId = stages[0]?.id ?? '';

    await ann.deals.create({ stageId, name: 'Mine', assignedUserIds: ['ann'] });
    await ann.deals.create({ stageId, name: "Bob's", assignedUserIds: ['bob'] });
    await ann.deals.create({ stageId, name: 'Nobody' });

    const assigned = (value: unknown, op = 'in') =>
      ann.deals.list({
        pipelineId: pipeline.id,
        filter: listFilter([{ path: 'subject.assignedUserIds', op, value }]),
      });

    expect(names(await assigned(['me']))).toEqual(['Mine']);
    expect(names(await assigned(['me', 'bob']))).toEqual(["Bob's", 'Mine']);
    expect(names(await assigned('bob', 'eq'))).toEqual(["Bob's"]);
    expect(names(await assigned(undefined, 'not_exists'))).toEqual(['Nobody']);

    // `me` is whoever asks: Bob's deal for Bob.
    const bob = clientAs('org-df1', undefined, 'bob');

    expect(
      names(
        await bob.deals.list({
          pipelineId: pipeline.id,
          filter: listFilter([{ path: 'subject.assignedUserIds', op: 'in', value: ['me'] }]),
        }),
      ),
    ).toEqual(["Bob's"]);
  });

  it('combines rules, all or any, with search, and applies them to the totals', async () => {
    const client = clientAs('org-df2');
    const { pipeline, stages } = await pipelineWith(client, ['Open']);
    const stageId = stages[0]?.id ?? '';

    await client.deals.create({
      stageId,
      name: 'Big laptop order',
      priority: 'high',
      lines: [{ name: 'Laptop', quantity: 1, unitPrice: 5000 }],
    });
    await client.deals.create({ stageId, name: 'Small laptop order', priority: 'low' });
    await client.deals.create({ stageId, name: 'Phones', priority: 'high' });

    const high = { path: 'subject.priority', op: 'in', value: ['high'] };
    const big = { path: 'subject.totalAmount', op: 'gte', value: 1000 };

    expect(
      names(await client.deals.list({ pipelineId: pipeline.id, filter: listFilter([high]) })),
    ).toEqual(['Big laptop order', 'Phones']);

    await expect(
      client.deals.list({ pipelineId: pipeline.id, filter: listFilter([high]), search: 'laptop' }),
    ).resolves.toMatchObject({ items: [{ name: 'Big laptop order' }] });
    expect(
      names(await client.deals.list({ pipelineId: pipeline.id, filter: listFilter([high, big]) })),
    ).toEqual(['Big laptop order']);
    expect(
      names(
        await client.deals.list({
          pipelineId: pipeline.id,
          filter: listFilter([big, high], 'any'),
        }),
      ),
    ).toEqual(['Big laptop order', 'Phones']);
    await expect(
      client.deals.totals({ pipelineId: pipeline.id, filter: listFilter([high]) }),
    ).resolves.toEqual([{ currency: 'MNT', deals: 2, amount: 5000, unusedAmount: 0 }]);
  });

  it('narrows by a team and the teams under it, and by dates', async () => {
    const client = clientAs('org-df3');
    const { pipeline, stages } = await pipelineWith(client, ['Open']);
    const stageId = stages[0]?.id ?? '';
    const sales = await unitIn('org-df3', { kind: 'department', name: 'Sales' });

    const retail = await unitIn('org-df3', {
      kind: 'department',
      name: 'Retail',
      parentId: sales.id,
    });

    await client.deals.create({ stageId, name: 'Retail deal', departmentIds: [retail.id] });
    await client.deals.create({
      stageId,
      name: 'Old',
      closeDate: new Date(Date.now() - 40 * 86_400_000),
    });

    const list = (rules: unknown[]) =>
      client.deals.list({ pipelineId: pipeline.id, filter: listFilter(rules) });

    expect(
      names(await list([{ path: 'subject.departmentIds', op: 'in', value: [sales.id] }])),
    ).toEqual(['Retail deal']);
    expect(
      names(
        await list([
          { path: 'subject.closeDate', op: 'more_than_ago', value: { amount: 30, unit: 'days' } },
        ]),
      ),
    ).toEqual(['Old']);
    expect(names(await list([{ path: 'subject.closeDate', op: 'not_exists' }]))).toEqual([
      'Retail deal',
    ]);
  });

  it("refuses a field the list doesn't have and an operator its field can't use", async () => {
    const client = clientAs('org-df4');

    await expect(
      client.deals.list({ filter: listFilter([{ path: 'subject.orgId', op: 'eq', value: 'x' }]) }),
    ).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    await expect(
      client.deals.list({
        filter: listFilter([{ path: 'subject.totalAmount', op: 'contains', value: 'x' }]),
      }),
    ).rejects.toMatchObject({ code: 'INVALID_FILTER' });
    await expect(client.deals.list({ filter: 'not json' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });
});
