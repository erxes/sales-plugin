import { sql } from 'drizzle-orm';
import { dealLines, deals } from '../../api/src/db/schema/deals.ts';
import { labels } from '../../api/src/db/schema/pipelines.ts';
import { IMPORTER, Text } from '../../api/src/legacy/officenext/common.ts';
import {
  convertDeal,
  type DealLinks,
  type DealRow,
  type LineRow,
} from '../../api/src/legacy/officenext/deals.ts';
import { labelKey, NO_STAGE } from '../../api/src/legacy/officenext/pipelines.ts';
import { type Contacts, loadContacts } from './contacts.ts';
import { documents, idOf, idsIn, readAll, type Run } from './run.ts';
import { BATCH, type Pending, writeRows } from './writer.ts';

/** Deals (and the purchases and growth hacks that become deals), their lines and labels. */

const DEAL_SOURCES = [
  'erxes.deals',
  'erxes.purchases',
  'erxes.growth_hacks',
  'erxes_office.deals',
  'erxes_office.growth_hacks',
];

const LABEL_SOURCES = [
  'erxes.sales_pipeline_labels',
  'erxes.pipeline_labels',
  'erxes.purchases_pipeline_labels',
  'erxes.growthhacks_pipeline_labels',
  'erxes_office.pipeline_labels',
];

/** Old tags deals carry; their type is `sales:deal` or `deal`. */
const TAG_TYPES = ['sales:deal', 'deal'];

type LabelRow = typeof labels.$inferInsert;

interface Lookups {
  stageIds: Set<string>;
  pipelineOf: Map<string, string>;
  /** Kept label id by `labelKey`, and each old label's key. */
  labelIds: Map<string, string>;
  oldLabels: Map<string, { pipelineId: string; name: string; color: string }>;
  tags: Map<string, { name: string; color: string; type: string | null }>;
  products: Map<string, string>;
  numbers: Set<string>;
}

const loadLookups = async (run: Run): Promise<Lookups> => {
  const { orgId } = run.context;

  const stageRows = await run.tx.execute<{ id: string; pipeline_id: string }>(
    sql`select id, pipeline_id from sales_stages where org_id = ${orgId}`,
  );

  const labelRows = await run.tx.execute<{
    id: string;
    pipeline_id: string;
    name: string;
    color: string;
  }>(sql`select id, pipeline_id, name, color from sales_labels where org_id = ${orgId}`);

  const numberRows = await run.tx.execute<{ number: string }>(
    sql`select number from sales_deals where org_id = ${orgId} and number is not null`,
  );

  const oldLabels = new Map<string, { pipelineId: string; name: string; color: string }>();

  for (const source of LABEL_SOURCES) {
    for (const label of await readAll(run, source)) {
      const [pipelineId, name] = [Text.parse(label.pipelineId), Text.parse(label.name)];

      if (pipelineId && name && !oldLabels.has(idOf(label)))
        oldLabels.set(idOf(label), {
          pipelineId,
          name,
          color: Text.parse(label.colorCode) ?? '#64748b',
        });
    }
  }

  const tags = new Map<string, { name: string; color: string; type: string | null }>();

  for (const tag of await readAll(run, 'erxes.tags')) {
    const name = Text.parse(tag.name);

    if (name)
      tags.set(idOf(tag), {
        name,
        color: Text.parse(tag.colorCode) ?? '#64748b',
        type: Text.parse(tag.type),
      });
  }

  const products = new Map<string, string>();

  for (const source of ['erxes.products', 'erxes_office.products']) {
    for (const product of await readAll(run, source)) {
      const name = Text.parse(product.name);
      const id = run.context.mapId('product', idOf(product));

      if (name && !products.has(id)) products.set(id, name);
    }
  }

  return {
    stageIds: new Set(stageRows.rows.map((row) => row.id)),
    pipelineOf: new Map(stageRows.rows.map((row) => [row.id, row.pipeline_id])),
    labelIds: new Map(
      labelRows.rows.map((row) => [
        labelKey({ pipelineId: row.pipeline_id, name: row.name, color: row.color }),
        row.id,
      ]),
    ),
    oldLabels,
    tags,
    products,
    numbers: new Set(numberRows.rows.map((row) => row.number)),
  };
};

/** The links a deal's conversion asks for; tags it carries become labels in `pending`. */
const linksFor = (
  run: Run,
  lookups: Lookups,
  contacts: Contacts,
  pending: Map<string, Pending<LabelRow>>,
  usedTags: Set<string>,
): DealLinks => ({
  stageOf: (stageId) => (stageId && lookups.stageIds.has(stageId) ? stageId : NO_STAGE.stageId),
  labelsIn: (stageId, labelIds, tagIds) => {
    const pipelineId = lookups.pipelineOf.get(stageId) ?? '';

    const fromLabels = labelIds.flatMap((id) => {
      const old = lookups.oldLabels.get(id);

      const kept =
        old && old.pipelineId === pipelineId ? lookups.labelIds.get(labelKey(old)) : undefined;

      return kept ? [kept] : [];
    });

    const fromTags = tagIds.flatMap((tagId) => {
      const tag = lookups.tags.get(tagId);

      if (!tag) return [];

      const key = labelKey({ pipelineId, name: tag.name, color: tag.color });
      const id = lookups.labelIds.get(key) ?? `${tagId}/${pipelineId}`;

      if (!lookups.labelIds.has(key)) {
        lookups.labelIds.set(key, id);
        pending.set(id, {
          row: {
            id,
            orgId: run.context.orgId,
            pipelineId,
            name: tag.name,
            color: tag.color,
            createdBy: IMPORTER,
          },
          source: 'erxes.tags',
          id: tagId,
          key: id,
        });
      }

      usedTags.add(tagId);

      return [id];
    });

    return [...new Set([...fromLabels, ...fromTags])];
  },
  contacts: contacts.contacts,
  productName: (productId) => lookups.products.get(productId) ?? null,
});

interface Batch {
  deals: Pending<DealRow>[];
  lines: { source: string; dealId: string; line: LineRow }[];
}

const flush = async (
  run: Run,
  batch: Batch,
  pending: Map<string, Pending<LabelRow>>,
  dealIds: Set<string>,
) => {
  await writeRows(run.tx, run.report, labels, labels.id, [...pending.values()]);
  pending.clear();

  const inserted = await writeRows(run.tx, run.report, deals, deals.id, batch.deals);

  for (const id of inserted) dealIds.add(id);

  const lines = batch.lines.flatMap(({ source, dealId, line }) => {
    if (dealIds.has(dealId))
      return [{ row: line, source, id: line.id ?? dealId, key: line.id ?? '' }];

    run.report.skip(source, line.id ?? dealId, 'deal not imported');

    return [];
  });

  await writeRows(run.tx, run.report, dealLines, dealLines.id, lines);
  batch.deals = [];
  batch.lines = [];

  return inserted;
};

const convertOne = (
  run: Run,
  source: string,
  document: Record<string, unknown>,
  links: DealLinks,
  lookups: Lookups,
  batch: Batch,
) => {
  const linesSource = `${source}.productsData`;
  const raw = Array.isArray(document.productsData) ? document.productsData.length : 0;
  const converted = convertDeal(document, run.context, links);

  run.report.seen(source);
  run.report.seen(linesSource, raw);

  if ('skip' in converted) {
    run.report.skip(source, idOf(document), converted.skip);

    for (let index = 0; index < raw; index += 1)
      run.report.skip(linesSource, idOf(document), 'deal not imported');

    return;
  }

  const { deal, lines } = converted.row;
  const notes = converted.notes ?? [];

  if (deal.number && lookups.numbers.has(deal.number)) {
    notes.push('number used by another deal: cleared');
    deal.number = null;
  }

  if (deal.number) lookups.numbers.add(deal.number);

  for (let index = lines.length; index < raw; index += 1)
    run.report.skip(linesSource, idOf(document), 'blank line');

  batch.deals.push({ row: deal, source, id: deal.id ?? idOf(document), key: deal.id ?? '', notes });
  batch.lines.push(...lines.map((line) => ({ source: linesSource, dealId: deal.id ?? '', line })));
};

export const importDeals = async (run: Run) => {
  const lookups = await loadLookups(run);
  const contacts = await loadContacts(run);
  const dealIds = await idsIn(run, 'sales_deals');
  const pending = new Map<string, Pending<LabelRow>>();
  const usedTags = new Set<string>();
  const links = linksFor(run, lookups, contacts, pending, usedTags);
  const taken = new Set<string>();
  const inserted = new Set<string>();
  const batch: Batch = { deals: [], lines: [] };

  const write = async () => {
    for (const id of await flush(run, batch, pending, dealIds)) inserted.add(id);
  };

  for (const source of DEAL_SOURCES) {
    for await (const document of documents(run, source)) {
      if (taken.has(idOf(document))) {
        run.report.seen(source);
        run.report.skip(
          source,
          idOf(document),
          'same deal already taken from an earlier collection',
        );
        continue;
      }

      taken.add(idOf(document));
      convertOne(run, source, document, links, lookups, batch);

      if (batch.deals.length >= BATCH) await write();
    }
  }

  await write();
  contacts.settle(inserted, dealIds);

  for (const [tagId, tag] of lookups.tags) {
    if (!tag.type || !TAG_TYPES.includes(tag.type)) continue;

    run.report.seen('erxes.tags');

    if (!usedTags.has(tagId)) run.report.skip('erxes.tags', tagId, 'no imported deal carries it');
  }
};
