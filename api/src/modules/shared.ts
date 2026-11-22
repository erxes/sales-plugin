import { passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { getTableColumns, sql, type Table } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { Tx } from '#/db/client.ts';
import { z } from 'zod';

/** A table's columns without `org_id`, which the caller already knows. */
export const columnsOf = <T extends Table>(table: T) => {
  const { orgId: _orgId, ...columns } = getTableColumns(table);

  return columns;
};

/** What a delete answers: the id it removed. */
export const Removed = z.object({ id: z.string() });

/** A cursor page: `nextCursor` is the id to pass for the next one. */
export const CursorPage = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() });

/** A cursor page with the count of every match, which the filter bar shows. */
export const CountedCursorPage = <T extends z.ZodType>(item: T) =>
  CursorPage(item).extend({ totalCount: z.number() });

/** An offset page with the count of every match. */
export const CountedPage = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), totalCount: z.number() });

export const notFound = (what: string) =>
  new ORPCError('NOT_FOUND', { message: `No such ${what}` });

/** The first row, or NOT_FOUND. */
export const found =
  (what: string) =>
  <T>(rows: T[]): T => {
    const [row] = rows;

    if (!row) throw notFound(what);

    return row;
  };

/**
 * For a core call's `.catch`: null when core no longer has the record. Core's other refusals
 * (a 4xx) reach the caller with their code and data; no answer, a 5xx or a refused plugin token
 * is 503, naming `what` could not be reached (`passCoreError`).
 */
export const goneFromCore = (what: string) => (error: unknown) => {
  if (error instanceof ORPCError && error.status === 404) return null;

  return passCoreError(what)(error);
};

export const Id = z.string().trim().min(1).max(64);
export const Ids = z.array(Id).max(500);
export const Name = z.string().trim().min(1).max(200);

/** A quantity rounded to the four decimal places its column keeps (0.1 + 0.2 → 0.3). */
export const Quantity = (max: number) =>
  z
    .number()
    .transform((value) => Math.round(value * 10_000) / 10_000)
    .pipe(z.number().positive().max(max));

export const Color = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/**
 * Runs `work` for each item, one after another: a transaction holds one connection, and each
 * step may lock or move what the next reads.
 */
export const inSequence = <T>(items: T[], work: (item: T) => Promise<unknown>) =>
  items.reduce<Promise<unknown>>((done, item) => done.then(() => work(item)), Promise.resolve());

/** `inSequence`, keeping what each step gives, in the items' order. */
export const mapInSequence = <T, R>(items: T[], work: (item: T) => Promise<R>) =>
  items.reduce<Promise<R[]>>(
    (done, item) => done.then(async (results) => [...results, await work(item)]),
    Promise.resolve([]),
  );

/** New positions for rows the member dragged: the list's ids in their new order. */
export const Reorder = z.object({ ids: z.array(Id).min(1).max(500) });

export const Reordered = z.object({ updated: z.number() });

/** Sets `order` to each id's position in `ids`; returns how many rows it moved. */
export const applyOrder = async (
  tx: Tx,
  target: PgTable & { id: PgColumn; order: PgColumn },
  ids: string[],
) => {
  const result = await tx.execute(sql`
    update ${target} set "order" = moved.position - 1
    from unnest(${sql.param(ids)}::text[]) with ordinality as moved(id, position)
    where ${target.id} = moved.id`);

  return { updated: result.rowCount ?? 0 };
};
