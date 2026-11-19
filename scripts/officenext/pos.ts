import { erkhetPosConfigs } from '../../api/src/db/schema/erkhet.ts';
import {
  pos,
  posOrderLines,
  posOrders,
  posSlots,
  productGroups,
} from '../../api/src/db/schema/pos.ts';
import { Text } from '../../api/src/legacy/officenext/common.ts';
import {
  convertOrder,
  convertOrderLines,
  type OrderLineRow,
  type OrderRow,
} from '../../api/src/legacy/officenext/orders.ts';
import {
  convertPos,
  convertPosErkhet,
  convertProductGroup,
  convertSlot,
} from '../../api/src/legacy/officenext/pos.ts';
import { type Doc, documents, idOf, idsIn, leaveOut, readAll, type Run } from './run.ts';
import { type Pending, writeRows } from './writer.ts';

/** POS settings, slots, product groups, orders and their lines, and covers. */

export const importPos = async (run: Run) => {
  const items: Pending<typeof pos.$inferInsert>[] = [];
  const erkhet: Pending<typeof erkhetPosConfigs.$inferInsert>[] = [];

  for await (const document of documents(run, 'erxes.pos')) {
    run.report.seen('erxes.pos');

    const id = idOf(document);
    const converted = convertPos(document, run.context);

    if ('skip' in converted) {
      run.report.skip('erxes.pos', id, converted.skip);
      continue;
    }

    items.push({ ...converted, source: 'erxes.pos', id, key: id });

    const config = convertPosErkhet(document, run.context);

    run.report.seen('erxes.pos.erkhetConfig');

    if (config === null) run.report.skip('erxes.pos.erkhetConfig', id, 'not sent to Erkhet');
    else if ('row' in config)
      erkhet.push({ ...config, source: 'erxes.pos.erkhetConfig', id, key: config.row.id ?? id });
  }

  await writeRows(run.tx, run.report, pos, pos.id, items);
  await writeRows(run.tx, run.report, erkhetPosConfigs, erkhetPosConfigs.id, erkhet);
};

/** Rows that belong to a POS, kept when the POS landed. */
const forPos = async <R extends { posId: string }>(
  run: Run,
  sources: string[],
  convert: (document: Doc) => { row: R; notes?: string[] } | { skip: string },
) => {
  const posIds = await idsIn(run, 'sales_pos');
  const items: Pending<R>[] = [];
  const taken = new Set<string>();

  for (const source of sources) {
    for await (const document of documents(run, source)) {
      run.report.seen(source);

      const id = idOf(document);
      const converted = convert(document);

      if ('skip' in converted) run.report.skip(source, id, converted.skip);
      else if (taken.has(id))
        run.report.skip(source, id, 'same row already taken from an earlier collection');
      else if (!posIds.has(converted.row.posId))
        run.report.skip(source, id, 'POS not imported (deleted in old erxes)');
      else {
        taken.add(id);
        items.push({ ...converted, source, id, key: id });
      }
    }
  }

  return items;
};

export const importPosParts = async (run: Run) => {
  const slots = await forPos(run, ['erxes.pos_slots', 'erxes.posclient_slots'], (document) =>
    convertSlot(document, run.context),
  );

  await writeRows(run.tx, run.report, posSlots, posSlots.id, slots);

  const groups = await forPos(run, ['erxes.product_groups'], (document) =>
    convertProductGroup(document, run.context),
  );

  await writeRows(run.tx, run.report, productGroups, productGroups.id, groups);

  // Cash-ups had no rows to copy.
  for (const source of ['erxes.pos_covers', 'erxes.posclient_covers']) {
    await leaveOut(run, source, 'had no rows when the importer was written: copy them by hand');
  }
};

/** The POS a client's order belongs to: `posId`, else the POS whose token it carries. */
const posOfOrder = async (run: Run) => {
  const byToken = new Map<string, string>();

  for (const till of await readAll(run, 'erxes.pos')) {
    const token = Text.parse(till.token);

    if (token) byToken.set(token, idOf(till));
  }

  return (document: Doc) =>
    Text.parse(document.posId) ?? byToken.get(Text.parse(document.posToken) ?? '') ?? null;
};

const productNames = async (run: Run) => {
  const names = new Map<string, string>();

  for (const product of await readAll(run, 'erxes.products')) {
    const name = Text.parse(product.name);

    if (name) names.set(run.context.mapId('product', idOf(product)), name);
  }

  return (productId: string) => names.get(productId) ?? null;
};

export const importOrders = async (run: Run) => {
  const posIds = await idsIn(run, 'sales_pos');
  const posOf = await posOfOrder(run);
  const productName = await productNames(run);

  const clientItems = Map.groupBy(
    await readAll(run, 'erxes.posclient_order_items'),
    (item) => Text.parse(item.orderId) ?? '',
  );

  const orders: Pending<OrderRow>[] = [];
  const lines: { source: string; orderId: string; row: OrderLineRow }[] = [];

  for (const source of ['erxes.pos_orders', 'erxes.posclient_orders']) {
    for await (const document of documents(run, source)) {
      run.report.seen(source);

      const id = idOf(document);
      const posId = posOf(document);
      const converted = posId ? convertOrder(document, run.context, posId) : { skip: 'no POS' };

      if ('skip' in converted) run.report.skip(source, id, converted.skip);
      else if (orders.some((order) => order.id === id))
        run.report.skip(source, id, 'the office’s copy of the order is used');
      else if (!posIds.has(posId ?? '')) run.report.skip(source, id, 'POS not imported');
      else {
        orders.push({ ...converted, source, id, key: id });

        const [items, linesSource] =
          source === 'erxes.pos_orders'
            ? [Array.isArray(document.items) ? document.items : [], 'erxes.pos_orders.items']
            : [clientItems.get(id) ?? [], 'erxes.posclient_order_items'];

        const { rows, skipped } = convertOrderLines(items, id, run.context, productName);

        run.report.seen(linesSource, items.length);

        for (let index = 0; index < skipped; index += 1)
          run.report.skip(linesSource, id, 'no product');

        lines.push(...rows.map((row) => ({ source: linesSource, orderId: id, row })));
      }
    }
  }

  const inserted = await writeRows(run.tx, run.report, posOrders, posOrders.id, orders);
  const known = new Set([...(await idsIn(run, 'sales_pos_orders')), ...inserted]);

  // Client items of orders taken from the office's copy are the same lines again.
  for (const [orderId, items] of clientItems) {
    if (
      !lines.some(
        (line) => line.orderId === orderId && line.source === 'erxes.posclient_order_items',
      )
    ) {
      run.report.seen('erxes.posclient_order_items', items.length);

      for (const item of items)
        run.report.skip(
          'erxes.posclient_order_items',
          idOf(item),
          known.has(orderId)
            ? 'the office’s copy of the order’s lines is used'
            : 'order not imported',
        );
    }
  }

  await writeRows(
    run.tx,
    run.report,
    posOrderLines,
    posOrderLines.id,
    lines.flatMap((line) => {
      if (known.has(line.orderId))
        return [
          {
            row: line.row,
            source: line.source,
            id: line.row.id ?? line.orderId,
            key: line.row.id ?? '',
          },
        ];

      run.report.skip(line.source, line.row.id ?? line.orderId, 'order not imported');

      return [];
    }),
  );
};
