import { and, count, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { audit } from '#/db/core-functions.ts';
import { pos } from '#/db/schema/pos.ts';
import { posCoverReopenings, posCovers } from '#/db/schema/posCovers.ts';
import { reads, writes } from '#/orpc.ts';
import { escapeLike, FilterParam } from '@erxes/plugin-sdk/filter';
import { compileListFilter, type ListFields } from '#/modules/listFilter.ts';
import { columnsOf, CountedCursorPage, found, Id, Removed } from '#/modules/shared.ts';
import { PosCover } from './schemas.ts';

const columns = columnsOf(posCovers);
const one = found('cover');
const view = permission('pos_cover.view');
const manage = permission('pos_cover.manage');

/** What the covers' filter bar narrows by: `subject.<column>` as the UI's fields name them. */
const coverFilterFields: ListFields = {
  'subject.status': { expr: posCovers.status, type: 'select' },
  'subject.userId': { expr: posCovers.userId, type: 'member' },
  'subject.beginAt': { expr: posCovers.beginAt, type: 'date' },
  'subject.endAt': { expr: posCovers.endAt, type: 'date' },
  'subject.note': { expr: posCovers.note, type: 'text' },
};

/** Newest first, narrowed by the filter bar's conditions; `totalCount` counts every match. */
const list = reads(view)
  .route({
    summary: 'List till covers, newest first, searched by description or note, filtered and paged',
  })
  .input(
    z.object({
      posId: Id.optional(),
      /** The description or the office's note. */
      search: z.string().trim().max(200).optional(),
      filter: FilterParam.optional(),
      cursor: Id.optional(),
      limit: z.int().min(1).max(100).default(30),
    }),
  )
  .output(CountedCursorPage(PosCover.extend({ posName: z.string() })))
  .handler(async ({ input, context: { tx, member } }) => {
    const where = and(
      input.posId ? eq(posCovers.posId, input.posId) : undefined,
      input.search
        ? or(
            ilike(posCovers.description, `%${escapeLike(input.search)}%`),
            ilike(posCovers.note, `%${escapeLike(input.search)}%`),
          )
        : undefined,
      compileListFilter(coverFilterFields, input.filter, member.userId),
    );

    const after = input.cursor
      ? sql`(${posCovers.createdAt}, ${posCovers.id}) < (select created_at, id from ${posCovers} where id = ${input.cursor})`
      : undefined;

    const rows = await tx
      .select({ ...columns, posName: pos.name })
      .from(posCovers)
      .innerJoin(pos, eq(pos.id, posCovers.posId))
      .where(and(where, after))
      .orderBy(desc(posCovers.createdAt), desc(posCovers.id))
      .limit(input.limit + 1);

    const [total] = await tx.select({ count: count() }).from(posCovers).where(where);
    const items = rows.slice(0, input.limit);

    return {
      items,
      nextCursor: rows.length > input.limit ? (items.at(-1)?.id ?? null) : null,
      totalCount: total?.count ?? 0,
    };
  });

const get = reads(view)
  .route({ summary: 'Get one till cover with its POS name' })
  .input(z.object({ id: Id }))
  .output(PosCover.extend({ posName: z.string() }))
  .handler(async ({ input, context: { tx } }) =>
    one(
      await tx
        .select({ ...columns, posName: pos.name })
        .from(posCovers)
        .innerJoin(pos, eq(pos.id, posCovers.posId))
        .where(eq(posCovers.id, input.id)),
    ),
  );

/** The office's note on a cover; the POS client never overwrites it. */
const update = writes(manage)
  .route({ summary: "Set or clear the office's note on a till cover" })
  .input(z.object({ id: Id, note: z.string().trim().max(2000).nullable() }))
  .output(PosCover)
  .handler(async ({ input, context: { tx, member } }) =>
    one(
      await tx
        .update(posCovers)
        .set({ note: input.note, updatedBy: member.userId })
        .where(eq(posCovers.id, input.id))
        .returning(columns),
    ),
  );

/**
 * Deletes a cover and sends it back to its till: the POS hub opens it again for the cashier to
 * correct and confirm, which sends it here anew.
 */
const remove = writes(manage)
  .route({
    summary: 'Delete a till cover and reopen it on its till for the cashier to correct and resend',
  })
  .input(z.object({ id: Id }))
  .output(Removed)
  .handler(async ({ input, context: { tx, member } }) => {
    const cover = one(
      await tx.delete(posCovers).where(eq(posCovers.id, input.id)).returning(columns),
    );

    await tx
      .insert(posCoverReopenings)
      .values({ orgId: member.orgId, posId: cover.posId, clientId: cover.clientId })
      .onConflictDoNothing();

    await audit(tx, member.userId, {
      action: 'pos_cover.removed',
      targetType: 'pos_cover',
      targetId: cover.id,
      label: cover.endAt?.toISOString() ?? cover.id,
    });

    return { id: cover.id };
  });

export const posCoverProcedures = { list, get, update, remove };
