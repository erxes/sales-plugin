import { DrizzleQueryError, type SQL } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { Report } from './report.ts';

export type Tx = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];

/** Rows one insert takes, well under Postgres's 65,535 parameters. */
export const BATCH = 500;

/** A row to insert, with the document it came from. */
export interface Pending<R> {
  row: R;
  /** The report's source (`erxes.deals`) and the document's id. */
  source: string;
  id: string;
  /** What `returning` gives back for the row: its id, or another key. */
  key: string;
  notes?: string[];
}

const TAKEN = 'already imported, or a unique key is taken';

/** Postgres's own message for a refused row, without drizzle's query text. */
const reasonOf = (error: unknown) => {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;

  return `refused: ${cause instanceof Error ? cause.message : String(cause)}`;
};

const chunks = <T>(items: T[]) =>
  Array.from({ length: Math.ceil(items.length / BATCH) }, (_, index) =>
    items.slice(index * BATCH, (index + 1) * BATCH),
  );

/**
 * Inserts the rows a batch at a time, each batch in a savepoint, skipping the ones that clash
 * (`ON CONFLICT DO NOTHING`). A batch Postgres refuses goes again row by row, so one bad row is
 * reported and the rest still land. Returns the keys inserted.
 */
export const writeRows = async <T extends PgTable>(
  tx: Tx,
  report: Report,
  table: T,
  key: AnyPgColumn | SQL,
  items: Pending<T['$inferInsert']>[],
) => {
  const inserted = new Set<string>();
  const refused = new Set<Pending<T['$inferInsert']>>();

  const insert = async (batch: Pending<T['$inferInsert']>[]) => {
    const rows = await tx.transaction(async (savepoint) =>
      savepoint
        .insert(table)
        .values(batch.map((item) => item.row))
        .onConflictDoNothing()
        .returning({ key }),
    );

    for (const row of rows) inserted.add(String(row.key));
  };

  for (const batch of chunks(items)) {
    try {
      await insert(batch);
    } catch {
      for (const item of batch) {
        try {
          await insert([item]);
        } catch (error) {
          report.skip(item.source, item.id, reasonOf(error));
          refused.add(item);
        }
      }
    }
  }

  for (const item of items) {
    if (refused.has(item)) continue;

    if (inserted.has(item.key)) {
      report.copied(item.source);
      report.changed(item.source, item.id, item.notes);
    } else {
      report.skip(item.source, item.id, TAKEN);
    }
  }

  return inserted;
};
