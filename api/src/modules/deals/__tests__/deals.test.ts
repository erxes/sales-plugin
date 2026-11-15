import { describe, expect, it } from 'vite-plus/test';
import { permission } from '#/core.ts';
import { clientAs, eventsOf, pipelineWith } from '#/test/client.ts';
import { addCompany, addCustomer, addProduct } from '#/test/fake-core.ts';
import { formatNumber } from '../numbering.ts';

const stageIds = (stages: { id: string }[]) => stages.map((stage) => stage.id);

describe('deals', () => {
  it('creates a deal with core products, prices its lines and totals them', async () => {
    const client = clientAs('org-d1');
    const { stages } = await pipelineWith(client, ['Open']);
    const [open] = stageIds(stages);
    const phone = await addProduct('org-d1', { name: 'Phone', price: 150_000, unit: 'pcs' });
    const customer = addCustomer('org-d1', { firstName: 'Ada' });

    const deal = await client.deals.create({
      stageId: open ?? '',
      name: 'Two phones',
      customerId: customer.id,
      lines: [
        { productId: phone.id, quantity: 2, discountPercent: 10 },
        { name: 'Setup', quantity: 1, unitPrice: 20_000, used: false },
      ],
    });

    expect(deal).toMatchObject({
      currency: 'MNT',
      totalAmount: 270_000,
      unusedAmount: 20_000,
      customerId: customer.id,
    });

    const detail = await client.deals.get({ id: deal.id });

    expect(detail.lines).toMatchObject([
      { name: 'Phone', unit: 'pcs', unitPrice: 150_000, discount: 30_000, amount: 270_000 },
      { name: 'Setup', amount: 20_000, used: false },
    ]);

    const [line] = detail.lines;

    await client.dealLines.update({
      id: line?.id ?? '',
      line: { productId: phone.id, quantity: 1 },
    });
    await expect(client.deals.get({ id: deal.id })).resolves.toMatchObject({
      totalAmount: 150_000,
    });
  });

  it('refuses a customer, company or product core does not have', async () => {
    const client = clientAs('org-d2');
    const { stages } = await pipelineWith(client, ['Open']);
    const stageId = stages[0]?.id ?? '';
    const bad = { code: 'BAD_REQUEST' };

    await expect(
      client.deals.create({ stageId, name: 'X', customerId: 'nobody' }),
    ).rejects.toMatchObject(bad);
    await expect(
      client.deals.create({ stageId, name: 'X', companyId: 'nothing' }),
    ).rejects.toMatchObject(bad);
    await expect(
      client.deals.create({ stageId, name: 'X', lines: [{ productId: 'none', quantity: 1 }] }),
    ).rejects.toMatchObject(bad);

    const company = addCompany('org-d2', 'Acme');

    await expect(
      client.deals.create({ stageId, name: 'Fine', companyId: company.id }),
    ).resolves.toMatchObject({ companyId: company.id });
  });

  it('keeps products the pipeline excludes off its deals', async () => {
    const client = clientAs('org-d3');
    const { board } = await pipelineWith(client);
    const allowed = await addProduct('org-d3', { name: 'Allowed', price: 1 });
    const other = await addProduct('org-d3', { name: 'Other', price: 1 });

    const pipeline = await client.pipelines.create({
      boardId: board.id,
      name: 'Only one product',
      productIds: [allowed.id],
      stages: [{ name: 'Open' }],
    });

    const [stage] = (await client.pipelines.get({ id: pipeline.id })).stages;

    await expect(
      client.deals.create({
        stageId: stage?.id ?? '',
        name: 'No',
        lines: [{ productId: other.id, quantity: 1 }],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      client.deals.create({
        stageId: stage?.id ?? '',
        name: 'Yes',
        lines: [{ productId: allowed.id, quantity: 1 }],
      }),
    ).resolves.toMatchObject({ totalAmount: 1 });
  });

  it('numbers deals from the pipeline format without repeats', async () => {
    const client = clientAs('org-d4');
    const board = await client.boards.create({ name: 'B' });

    const pipeline = await client.pipelines.create({
      boardId: board.id,
      name: 'Numbered',
      numberFormat: 'D-',
      numberSize: 3,
      stages: [{ name: 'Open' }],
    });

    const [stage] = (await client.pipelines.get({ id: pipeline.id })).stages;

    const created = await Promise.all(
      [1, 2, 3].map((n) => client.deals.create({ stageId: stage?.id ?? '', name: `Deal ${n}` })),
    );

    expect(created.map((deal) => deal.number ?? '').toSorted((a, b) => a.localeCompare(b))).toEqual(
      ['D-001', 'D-002', 'D-003'],
    );
    expect(formatNumber('{year}-', 7, 2, new Date('2026-03-04T00:00:00Z'))).toBe('2026-07');
  });

  it('moves a deal, publishing moved and won, and tells watchers', async () => {
    const client = clientAs('org-d5');
    const { stages } = await pipelineWith(client, ['New', 'Won']);
    const [fresh, won] = stageIds(stages);
    const deal = await client.deals.create({ stageId: fresh ?? '', name: 'Big one' });

    await clientAs('org-d5', undefined, 'watcher').deals.watch({ id: deal.id, watching: true });
    await expect(client.deals.move({ id: deal.id, stageId: won ?? '' })).resolves.toMatchObject({
      stageId: won,
    });

    const events = await eventsOf('org-d5');

    expect(events.map((event) => event.type)).toEqual([
      'sales.deal.created',
      'sales.deal.moved',
      'sales.deal.won',
    ]);
    expect(events[1]?.notify).toMatchObject({ userIds: ['watcher'] });
  });

  it('lets only listed members move deals into a restricted stage', async () => {
    const owner = clientAs('org-d6');
    const board = await owner.boards.create({ name: 'B' });

    const pipeline = await owner.pipelines.create({
      boardId: board.id,
      name: 'Gated',
      stages: [{ name: 'Open' }, { name: 'Approved', canMoveMemberIds: ['boss'] }],
    });

    const [open, approved] = stageIds((await owner.pipelines.get({ id: pipeline.id })).stages);
    const seller = [permission('deal.view'), permission('deal.manage')];
    const deal = await owner.deals.create({ stageId: open ?? '', name: 'Needs approval' });

    await expect(
      clientAs('org-d6', seller, 'seller').deals.move({ id: deal.id, stageId: approved ?? '' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      clientAs('org-d6', seller, 'boss').deals.move({ id: deal.id, stageId: approved ?? '' }),
    ).resolves.toMatchObject({ stageId: approved });
  });

  it('shows only own deals in a pipeline set to it', async () => {
    const owner = clientAs('org-d7');
    const board = await owner.boards.create({ name: 'B' });

    const pipeline = await owner.pipelines.create({
      boardId: board.id,
      name: 'Own only',
      onlyOwnDeals: true,
      stages: [{ name: 'Open' }],
    });

    const [open] = stageIds((await owner.pipelines.get({ id: pipeline.id })).stages);
    const seller = [permission('deal.view'), permission('deal.manage')];
    const ann = clientAs('org-d7', seller, 'ann');
    const bob = clientAs('org-d7', seller, 'bob');
    const mine = await ann.deals.create({ stageId: open ?? '', name: "Ann's" });

    await bob.deals.create({ stageId: open ?? '', name: "Bob's", assignedUserIds: ['ann'] });

    const seen = await ann.deals.list({ pipelineId: pipeline.id });

    expect(seen.items.map((deal) => deal.name).toSorted((a, b) => a.localeCompare(b))).toEqual([
      "Ann's",
      "Bob's",
    ]);
    await expect(bob.deals.get({ id: mine.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('filters, pages and totals deals', async () => {
    const client = clientAs('org-d8');
    const { pipeline, stages } = await pipelineWith(client, ['Open']);
    const stageId = stages[0]?.id ?? '';

    for (const n of [1, 2, 3]) {
      await client.deals.create({
        stageId,
        name: `Deal ${n}`,
        priority: n === 2 ? 'high' : 'low',
        lines: [{ name: 'Item', quantity: 1, unitPrice: n * 100 }],
      });
    }

    const first = await client.deals.list({ stageId, limit: 2 });
    const second = await client.deals.list({ stageId, limit: 2, cursor: first.nextCursor ?? '' });

    expect([...first.items, ...second.items].map((deal) => deal.name)).toEqual([
      'Deal 1',
      'Deal 2',
      'Deal 3',
    ]);
    await expect(
      client.deals.list({ pipelineId: pipeline.id, priority: 'high' }),
    ).resolves.toMatchObject({ items: [{ name: 'Deal 2' }] });
    await expect(client.deals.totals({ pipelineId: pipeline.id })).resolves.toEqual([
      { currency: 'MNT', deals: 3, amount: 600, unusedAmount: 0 },
    ]);
    await expect(client.stages.list({ pipelineId: pipeline.id })).resolves.toMatchObject([
      { dealCount: 3, amounts: [{ currency: 'MNT', amount: 600 }] },
    ]);
  });

  it("lists a customer's or company's deals across pipelines, with their stage", async () => {
    const client = clientAs('org-d14');
    const sales = await pipelineWith(client, ['Lead']);
    const support = await pipelineWith(client, ['Open']);
    const customer = addCustomer('org-d14', { firstName: 'Bold' });
    const company = addCompany('org-d14', 'Tenger');

    await client.deals.create({
      stageId: sales.stages[0]?.id ?? '',
      name: 'Laptops',
      customerId: customer.id,
    });
    await client.deals.create({
      stageId: support.stages[0]?.id ?? '',
      name: 'Repairs',
      customerId: customer.id,
      companyId: company.id,
    });
    await client.deals.create({ stageId: sales.stages[0]?.id ?? '', name: 'Someone else' });

    const mine = await client.deals.list({ customerId: customer.id });

    expect(mine.items.map((deal) => [deal.name, deal.stageName, deal.pipelineName])).toEqual([
      ['Repairs', 'Open', support.pipeline.name],
      ['Laptops', 'Lead', sales.pipeline.name],
    ]);
    await expect(client.deals.list({ companyId: company.id })).resolves.toMatchObject({
      items: [{ name: 'Repairs', companyId: company.id }],
    });
  });

  it('copies, archives and deletes deals with their checklists', async () => {
    const client = clientAs('org-d9');
    const { stages } = await pipelineWith(client, ['Open']);
    const deal = await client.deals.create({ stageId: stages[0]?.id ?? '', name: 'Original' });
    const list = await client.checklists.create({ dealId: deal.id, title: 'Steps' });
    const [first] = await client.checklists.addItems({ checklistId: list.id, content: 'One\nTwo' });

    await client.checklists.updateItem({ id: first?.id ?? '', checked: true });
    await expect(client.checklists.list({ dealId: deal.id })).resolves.toMatchObject([
      { title: 'Steps', checked: 1, items: [{ content: 'One' }, { content: 'Two' }] },
    ]);

    const copy = await client.deals.copy({ id: deal.id });

    await expect(client.checklists.list({ dealId: copy.id })).resolves.toMatchObject([
      { title: 'Steps', items: [{ content: 'One', checked: true }, { content: 'Two' }] },
    ]);
    await client.deals.archive({ id: deal.id });
    await expect(client.deals.list({ archived: true })).resolves.toMatchObject({
      items: [{ id: deal.id }],
    });
    await expect(client.deals.remove({ id: copy.id })).resolves.toEqual({ id: copy.id });
    await expect(client.checklists.list({ dealId: copy.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it("never shows or changes another organisation's deals", async () => {
    const theirs = clientAs('org-d10');
    const { stages } = await pipelineWith(theirs, ['Open']);
    const deal = await theirs.deals.create({ stageId: stages[0]?.id ?? '', name: 'Theirs' });
    const ours = clientAs('org-d11');

    await expect(ours.deals.get({ id: deal.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(ours.deals.list({})).resolves.toMatchObject({ items: [] });
    await expect(
      ours.deals.create({ stageId: stages[0]?.id ?? '', name: 'Into their stage' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(ours.deals.remove({ id: deal.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('changes only the fields an update sends', async () => {
    const client = clientAs('org-d13');
    const { pipeline, stages } = await pipelineWith(client, ['Open']);

    const label = await client.labels.create({
      pipelineId: pipeline.id,
      name: 'Hot',
      color: '#ff0000',
    });

    const deal = await client.deals.create({
      stageId: stages[0]?.id ?? '',
      name: 'Before',
      description: 'Keep me',
      assignedUserIds: ['ann'],
      labelIds: [label.id],
    });

    await client.deals.update({ id: deal.id, name: 'After' });
    await expect(client.deals.get({ id: deal.id })).resolves.toMatchObject({
      name: 'After',
      description: 'Keep me',
      assignedUserIds: ['ann'],
      labelIds: [label.id],
    });

    const [stage] = stages;

    await client.stages.update({ id: stage?.id ?? '', name: 'Renamed', probability: 'won' });
    await client.stages.update({ id: stage?.id ?? '', name: 'Again' });
    await expect(client.stages.list({ pipelineId: pipeline.id })).resolves.toMatchObject([
      { name: 'Again', probability: 'won' },
    ]);
  });

  it('refuses members without the permission', async () => {
    const owner = clientAs('org-d12');
    const { stages } = await pipelineWith(owner, ['Open']);
    const deal = await owner.deals.create({ stageId: stages[0]?.id ?? '', name: 'D' });
    const viewer = clientAs('org-d12', [permission('deal.view')]);

    await expect(viewer.deals.get({ id: deal.id })).resolves.toMatchObject({ name: 'D' });
    await expect(viewer.deals.update({ id: deal.id, name: 'No' })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(viewer.deals.remove({ id: deal.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });
});
