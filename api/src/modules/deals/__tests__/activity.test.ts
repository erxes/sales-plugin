import { describe, expect, it } from 'vite-plus/test';
import { clientAs, eventsOf, pipelineWith } from '#/test/client.ts';
import { addCustomer, addProduct } from '#/test/fake-core.ts';

const ORG = 'org-activity';

describe("a deal's timeline", () => {
  it('publishes what happens to a deal, on the deal, in order', async () => {
    const client = clientAs(ORG);
    const { stages } = await pipelineWith(client, ['New', 'Won']);
    const [fresh, won] = stages;
    const phone = await addProduct(ORG, { name: 'Phone', price: 100 });
    const customer = addCustomer(ORG, { firstName: 'Ada' });
    const deal = await client.deals.create({ stageId: fresh?.id ?? '', name: 'Phones' });

    await client.deals.update({
      id: deal.id,
      name: 'Two phones',
      priority: 'high',
      assignedUserIds: ['ann'],
      customerId: customer.id,
    });
    await client.deals.update({ id: deal.id, priority: 'high', assignedUserIds: [] });

    const [line] = await client.dealLines.add({
      dealId: deal.id,
      lines: [{ productId: phone.id, quantity: 2 }],
    });

    await client.dealLines.remove({ dealId: deal.id, ids: [line?.id ?? ''] });

    const checklist = await client.checklists.create({ dealId: deal.id, title: 'Ship' });
    const [item] = await client.checklists.addItems({ checklistId: checklist.id, content: 'Box' });

    await client.checklists.updateItem({ id: item?.id ?? '', checked: true });
    await client.checklists.updateItem({ id: item?.id ?? '', content: 'Big box' });
    await client.deals.move({ id: deal.id, stageId: won?.id ?? '' });
    await client.deals.archive({ id: deal.id });
    await client.deals.archive({ id: deal.id });
    await client.deals.restore({ id: deal.id });

    const copy = await client.deals.copy({ id: deal.id });
    const events = await eventsOf(ORG);

    expect(events.map((event) => [event.type, event.summary])).toEqual([
      ['sales.deal.created', 'Deal Phones created'],
      ['sales.deal.changed', 'Renamed Phones to Two phones'],
      ['sales.deal.changed', 'Changed the priority of Two phones'],
      ['sales.deal.linked', 'Linked a customer to Two phones'],
      ['sales.deal.assigned', 'Assigned a member to Two phones'],
      ['sales.deal.unassigned', 'Unassigned a member from Two phones'],
      ['sales.deal.products_changed', 'Added Phone to Two phones'],
      ['sales.deal.products_changed', 'Removed Phone from Two phones'],
      ['sales.deal.checklist_checked', 'Checked "Box" on Two phones'],
      ['sales.deal.moved', 'Two phones moved from New to Won'],
      ['sales.deal.won', 'Two phones won'],
      ['sales.deal.archived', 'Two phones archived'],
      ['sales.deal.restored', 'Two phones restored'],
      ['sales.deal.copied', 'Copied from Two phones'],
    ]);
    expect(
      events
        .slice(0, -1)
        .every((event) => event.entityType === 'sales.deal' && event.entityId === deal.id),
    ).toBe(true);
    expect(events.at(-1)).toMatchObject({
      entityType: 'sales.deal',
      entityId: copy.id,
      payload: { dealId: copy.id, sourceId: deal.id },
    });
    expect(events[1]?.payload).toEqual({
      dealId: deal.id,
      name: 'Two phones',
      field: 'name',
      before: 'Phones',
      after: 'Two phones',
    });
    expect(events[2]?.payload).toMatchObject({ field: 'priority', before: null, after: 'high' });
    // Linking shows on the customer's timeline too.
    expect(events[3]).toMatchObject({
      subjectId: customer.id,
      payload: { contactType: 'customer', contactId: customer.id },
    });
    expect(events[4]?.notify).toMatchObject({ userIds: ['ann'] });
  });

  it("keeps one organisation's deal events from another", async () => {
    const client = clientAs('org-activity-a');
    const { stages } = await pipelineWith(client, ['New']);
    const deal = await client.deals.create({ stageId: stages[0]?.id ?? '', name: 'Private' });

    await client.deals.update({ id: deal.id, name: 'Still private' });

    expect(await eventsOf('org-activity-a')).toHaveLength(2);
    expect(await eventsOf('org-activity-b')).toEqual([]);
  });
});
