import { type Document, type Filter, type MongoClient, ObjectId } from 'mongodb';
import { sql } from 'drizzle-orm';
import type { Context, MapKind } from '../../api/src/legacy/officenext/common.ts';
import type { Report } from './report.ts';
import { BATCH, type Tx } from './writer.ts';

/** Everything a step needs: the open transaction, the old databases and the report. */
export interface Run {
  tx: Tx;
  mongo: MongoClient;
  report: Report;
  context: Context;
  /** `--limit`: documents read per collection, for development. */
  limit: number | undefined;
  /** `--only`: the one source collection to copy (`erxes.deals`). */
  only: string | undefined;
}

export type Doc = Record<string, unknown>;

/** Mongo's id field, which documents carry as `id` here, nested ones too. */
const MONGO_ID = '_id';

/** Mongo values as JSON would have them: ObjectIds as hex, nested documents as plain objects. */
const plain = (value: unknown): unknown => {
  if (value instanceof ObjectId) return value.toHexString();

  if (Array.isArray(value)) return value.map(plain);

  if (value instanceof Date || value === null || typeof value !== 'object') return value;

  return plainDoc(value);
};

/** Old documents as stored: old erxes made string ids (Meteor's), not ObjectIds. */
type Stored = Record<string, unknown> & Record<typeof MONGO_ID, string>;

/** A document as plain values, its `_id` as `id`. */
const plainDoc = (document: Document): Doc =>
  Object.fromEntries(
    Object.entries(document).map(([key, value]) => [key === MONGO_ID ? 'id' : key, plain(value)]),
  );

/** `erxes.deals` → the database and the collection. */
const locate = (source: string) => {
  const [database = '', collection = ''] = source.split('.');

  return { database, collection };
};

/** Streams a collection's documents (`erxes.deals`), as plain values; none for other collections than `--only`. */
export async function* documents(run: Run, source: string, filter: Filter<Stored> = {}) {
  if (run.only === undefined || run.only === source) yield* lookup(run, source, filter);
}

/** Streams a collection whatever `--only` says: what other rows are looked up in. */
async function* lookup(run: Run, source: string, filter: Filter<Stored> = {}) {
  const { database, collection } = locate(source);

  const cursor = run.mongo
    .db(database)
    .collection<Stored>(collection)
    .find(filter, { batchSize: BATCH });

  if (run.limit !== undefined) cursor.limit(run.limit);

  for await (const document of cursor) yield plainDoc(document);
}

/** A whole (small) collection. */
export const readAll = async (run: Run, source: string, filter: Filter<Stored> = {}) => {
  const all: Doc[] = [];

  for await (const document of lookup(run, source, filter)) all.push(document);

  return all;
};

export const idOf = (document: Doc) => String(document.id);

/** Which of `ids` exist in a collection, asked a batch at a time. */
export const existing = async (run: Run, source: string, ids: string[]) => {
  const found = new Set<string>();

  for (let start = 0; start < ids.length; start += BATCH) {
    const filter = { [MONGO_ID]: { $in: ids.slice(start, start + BATCH) } };

    for await (const document of lookup(run, source, filter)) found.add(idOf(document));
  }

  return found;
};

/** The ids a sales table holds in the organisation now. Superusers skip row-level security, so this filters. */
export const idsIn = async (run: Run, table: string) => {
  const result = await run.tx.execute<{ id: string }>(
    sql`select id from ${sql.identifier(table)} where org_id = ${run.context.orgId}`,
  );

  return new Set(result.rows.map((row) => row.id));
};

/** The table core's importer fills; made here when sales runs first, with the same shape. */
const ID_MAP_DDL = [
  sql`create schema if not exists officenext_import`,
  sql`create table if not exists officenext_import.id_map(kind text, old_id text, new_id text, primary key(kind, old_id))`,
];

/** The id map, as `mapId`: an old id core merged into another row becomes that row's id. */
export const loadIdMap = async (tx: Tx) => {
  for (const statement of ID_MAP_DDL) await tx.execute(statement);

  const result = await tx.execute<{ kind: string; old_id: string; new_id: string }>(
    sql`select kind, old_id, new_id from officenext_import.id_map where new_id is not null and new_id <> old_id`,
  );

  const merged = new Map(result.rows.map((row) => [`${row.kind}\n${row.old_id}`, row.new_id]));

  return {
    size: merged.size,
    mapId: (kind: MapKind, id: string) => merged.get(`${kind}\n${id}`) ?? id,
  };
};

/** Counts a collection left out on purpose, every document skipped for `reason`. */
export const leaveOut = async (run: Run, source: string, reason: string) => {
  for await (const document of documents(run, source)) {
    run.report.seen(source);
    run.report.skip(source, idOf(document), reason);
  }
};
