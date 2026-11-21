import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { dealLines, deals, PRIORITIES } from '#/db/schema/deals.ts';
import { boards, pipelines, stages } from '#/db/schema/pipelines.ts';
import { ORDER_STATUSES, ORDER_TYPES, pos, posOrderLines, posOrders } from '#/db/schema/pos.ts';
import { RELATIONS } from '#/relations.ts';

// Core's customer filter reads these views (the manifest's `relations`) and refuses one whose
// columns don't hold what the manifest says, as Postgres type categories: N, D, S, B, and A
// (a text[]) for an array field.
const CATEGORY = {
  number: 'N',
  date: 'D',
  text: 'S',
  select: 'S',
  boolean: 'B',
  member: 'S',
  product: 'S',
} as const;

const columnsOf = async (orgId: string, view: string) =>
  withOrg(orgId, async (tx) => {
    const { rows } = await tx.execute<{ name: string; category: string; granted: boolean }>(sql`
      select a.attname as name, t.typcategory as category,
        has_table_privilege('erxes_core_reader', c.oid, 'SELECT') as granted
      from pg_class c
      join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      join pg_type t on t.oid = a.atttypid
      where c.relname = ${view} and c.relkind = 'v'`);

    return rows;
  });

const rowsOf = async (orgId: string, view: string) =>
  withOrg(orgId, async (tx) => {
    const { rows } = await tx.execute(sql`select * from ${sql.identifier(view)} order by 1, 2`);

    return rows;
  });

const byText = (a: unknown, b: unknown) => String(a).localeCompare(String(b));

/**
 * For Bat: a deal in an open, a won and a lost stage, one of each priority, an archived one
 * and a deal with no customer; a POS order of every status and type, one bought by a company.
 */
const seed = async (orgId: string) =>
  withOrg(orgId, async (tx) => {
    const by = { orgId, createdBy: 'user' };
    // Ids are unique across organisations.
    const id = (name: string) => `${name}-${orgId}`;

    await tx.insert(boards).values({ ...by, id: id('board'), name: 'Board' });
    await tx
      .insert(pipelines)
      .values({ ...by, id: id('main'), boardId: id('board'), name: 'Main' });
    await tx.insert(stages).values([
      { ...by, id: id('new'), pipelineId: id('main'), name: 'New', probability: '10' },
      { ...by, id: id('won'), pipelineId: id('main'), name: 'Won', probability: 'won' },
      { ...by, id: id('lost'), pipelineId: id('main'), name: 'Lost', probability: 'lost' },
    ]);

    const deal = (index: number, stageId: string) => ({
      ...by,
      stageId,
      initialStageId: id('new'),
      name: `Deal ${index}`,
      customerId: 'bat',
      priority: PRIORITIES[index % PRIORITIES.length],
      assignedUserIds: ['saraa'],
      totalAmount: 100_000 * (index + 1),
      currency: 'MNT',
    });

    const [first] = await tx
      .insert(deals)
      .values([
        deal(0, id('new')),
        deal(1, id('won')),
        deal(2, id('lost')),
        deal(3, id('new')),
        { ...deal(4, id('won')), archivedAt: new Date() },
        { ...deal(5, id('won')), customerId: null },
      ])
      .returning({ id: deals.id });

    await tx.insert(dealLines).values(
      [
        { orgId, dealId: first?.id ?? '', productId: 'phone', name: 'Phone', quantity: 1 },
        { orgId, dealId: first?.id ?? '', productId: 'phone', name: 'Phone', quantity: 2 },
        { orgId, dealId: first?.id ?? '', name: 'Typed in', quantity: 1 },
      ].map((line) => ({ ...line, currency: 'MNT', unitPrice: 1_000, amount: 1_000 })),
    );

    await tx.insert(pos).values({ ...by, id: id('till'), name: 'Main till' });

    const order = (index: number) => ({
      orgId,
      posId: id('till'),
      clientId: `client-${index}`,
      number: `#${index}`,
      status: ORDER_STATUSES[index % ORDER_STATUSES.length],
      type: ORDER_TYPES[index % ORDER_TYPES.length],
      buyerType: 'customer' as const,
      buyerId: 'bat',
      totalAmount: 10_000,
      currency: 'MNT',
      paidAt: index === 0 ? new Date() : null,
    });

    const [paid] = await tx
      .insert(posOrders)
      .values([
        ...Array.from({ length: ORDER_STATUSES.length * ORDER_TYPES.length }, (_, i) => order(i)),
        { ...order(99), buyerType: 'company', buyerId: 'acme' },
      ])
      .returning({ id: posOrders.id });

    await tx.insert(posOrderLines).values({
      orgId,
      orderId: paid?.id ?? '',
      productId: 'tea',
      name: 'Tea',
      quantity: 2,
      unitPrice: 5_000,
      amount: 10_000,
    });
  });

describe('customer relations: the views core’s customer filter reads', () => {
  it('has record_id and each field as the manifest types it, granted to core', async () => {
    const orgId = randomUUID();
    const found: Record<string, Record<string, string | boolean | undefined>> = {};
    const wanted: Record<string, Record<string, string | boolean>> = {};

    for (const relation of RELATIONS) {
      const columns = new Map(
        (await columnsOf(orgId, relation.view)).map((column) => [column.name, column]),
      );

      const keys = ['record_id', ...relation.fields.map((field) => field.key)];

      found[relation.view] = {
        granted: columns.get('record_id')?.granted,
        ...Object.fromEntries(keys.map((key) => [key, columns.get(key)?.category])),
      };
      wanted[relation.view] = {
        granted: true,
        record_id: 'S',
        ...Object.fromEntries(
          relation.fields.map((field) => [
            field.key,
            'array' in field && field.array ? 'A' : CATEGORY[field.type],
          ]),
        ),
      };
    }

    expect(found).toEqual(wanted);
  });

  it('reads every status, priority and type as one of the filter’s choices', async () => {
    const orgId = randomUUID();
    const seen: Record<string, unknown[]> = {};
    const options: Record<string, string[]> = {};

    await seed(orgId);

    for (const relation of RELATIONS) {
      const rows = await rowsOf(orgId, relation.view);

      for (const field of relation.fields) {
        if (field.type !== 'select') continue;

        const name = `${relation.view}.${field.key}`;

        seen[name] = [...new Set(rows.map((row) => row[field.key]))].toSorted(byText);
        options[name] = [...field.options].toSorted(byText);
      }
    }

    expect(seen).toEqual(options);
  });

  it('keeps to the customers’ records in the organisation core filters', async () => {
    const orgId = randomUUID();
    const other = randomUUID();

    await seed(orgId);
    await seed(other);

    // Archived deals and deals without a customer are left out; the other organisation's stay there.
    const dealsOf = await rowsOf(orgId, 'sales_customer_deals');

    expect(dealsOf).toHaveLength(4);
    expect(new Set(dealsOf.map((row) => row.org_id))).toEqual(new Set([orgId]));
    expect(dealsOf.find((row) => Number(row.amount) === 100_000)).toMatchObject({
      record_id: 'bat',
      pipeline: 'Main',
      stage: 'New',
      status: 'Open',
      assigned: ['saraa'],
      products: ['phone'],
    });

    // Orders a company bought aren't a customer's.
    const ordersOf = await rowsOf(orgId, 'sales_customer_pos_orders');

    expect(ordersOf).toHaveLength(ORDER_STATUSES.length * ORDER_TYPES.length);
    expect(new Set(ordersOf.map((row) => row.org_id))).toEqual(new Set([orgId]));
    expect(ordersOf.filter((row) => row.paid)).toMatchObject([
      { record_id: 'bat', pos: 'Main till', products: ['tea'] },
    ]);
  });
});
