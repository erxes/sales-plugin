import { and, asc, count, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { audit } from '#/db/core-functions.ts';
import { deals } from '#/db/schema/deals.ts';
import { boards, pipelines, stages } from '#/db/schema/pipelines.ts';
import { reads, writes } from '#/orpc.ts';
import { Pipeline } from '#/modules/pipelines/schemas.ts';
import { visiblePipelines } from '#/modules/pipelines/visibility.ts';
import {
  applyOrder,
  columnsOf,
  found,
  Id,
  Name,
  Removed,
  Reorder,
  Reordered,
} from '#/modules/shared.ts';

const columns = columnsOf(boards);
const Board = createSelectSchema(boards).omit({ orgId: true });
const one = found('board');

const boardErrors = {
  BOARD_HAS_DEALS: { status: 409, message: 'Archive the board: it still has deals' },
};

/** Boards in their order, each with the pipelines the member can see. */
const list = reads(permission('deal.view'))
  .route({
    summary: 'List boards in order, active or archived, each with the pipelines you can see',
  })
  .input(z.object({ archived: z.boolean().default(false) }))
  .output(
    z.array(
      Board.extend({ pipelines: z.array(Pipeline.pick({ id: true, boardId: true, name: true })) }),
    ),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const rows = await tx
      .select(columns)
      .from(boards)
      .where(input.archived ? isNotNull(boards.archivedAt) : isNull(boards.archivedAt))
      .orderBy(asc(boards.order), asc(boards.createdAt));

    const visible = await tx
      .select({ id: pipelines.id, boardId: pipelines.boardId, name: pipelines.name })
      .from(pipelines)
      .where(and(isNull(pipelines.archivedAt), visiblePipelines(member)))
      .orderBy(asc(pipelines.order), asc(pipelines.createdAt));

    return rows.map((board) => ({
      ...board,
      pipelines: visible.filter((pipeline) => pipeline.boardId === board.id),
    }));
  });

/** Open deals per board, for the board switcher. */
const counts = reads(permission('deal.view'))
  .route({ summary: 'Count open deals per board in the pipelines you can see' })
  .output(z.array(z.object({ boardId: z.string(), deals: z.number() })))
  .handler(async ({ context: { tx, member } }) =>
    tx
      .select({ boardId: pipelines.boardId, deals: count(deals.id) })
      .from(deals)
      .innerJoin(stages, eq(stages.id, deals.stageId))
      .innerJoin(pipelines, eq(pipelines.id, stages.pipelineId))
      .where(and(isNull(deals.archivedAt), visiblePipelines(member)))
      .groupBy(pipelines.boardId),
  );

const create = writes(permission('board.manage'))
  .route({ summary: 'Create a board, placed last' })
  .input(z.object({ name: Name }))
  .output(Board)
  .handler(async ({ input, context: { tx, member } }) => {
    const [last] = await tx
      .select({ order: sql<number>`coalesce(max(${boards.order}), -1)` })
      .from(boards);

    const board = one(
      await tx
        .insert(boards)
        .values({
          ...input,
          orgId: member.orgId,
          order: (last?.order ?? -1) + 1,
          createdBy: member.userId,
        })
        .returning(columns),
    );

    await audit(tx, member.userId, {
      action: 'board.created',
      targetType: 'board',
      targetId: board.id,
      label: board.name,
    });

    return board;
  });

const update = writes(permission('board.manage'))
  .route({ summary: 'Rename a board' })
  .input(z.object({ id: Id, name: Name }))
  .output(Board)
  .handler(async ({ input: { id, ...fields }, context: { tx } }) =>
    one(await tx.update(boards).set(fields).where(eq(boards.id, id)).returning(columns)),
  );

const setArchived = (archived: boolean) =>
  writes(permission('board.manage'))
    .route({ summary: archived ? 'Archive a board' : 'Restore an archived board' })
    .input(z.object({ id: Id }))
    .output(Board)
    .handler(async ({ input, context: { tx, member } }) => {
      const board = one(
        await tx
          .update(boards)
          .set({ archivedAt: archived ? new Date() : null })
          .where(eq(boards.id, input.id))
          .returning(columns),
      );

      await audit(tx, member.userId, {
        action: archived ? 'board.archived' : 'board.restored',
        targetType: 'board',
        targetId: board.id,
        label: board.name,
      });

      return board;
    });

/** Deletes a board with its pipelines and stages; one with deals is archived instead. */
const remove = writes(permission('board.manage'))
  .route({
    summary: 'Delete a board with its pipelines and stages for good; refused while it has deals',
  })
  .errors(boardErrors)
  .input(z.object({ id: Id }))
  .output(Removed)
  .handler(async ({ input, context: { tx, member }, errors }) => {
    const [withDeals] = await tx
      .select({ id: deals.id })
      .from(deals)
      .innerJoin(stages, eq(stages.id, deals.stageId))
      .innerJoin(pipelines, eq(pipelines.id, stages.pipelineId))
      .where(eq(pipelines.boardId, input.id))
      .limit(1);

    if (withDeals) throw errors.BOARD_HAS_DEALS();

    const board = one(
      await tx.delete(boards).where(eq(boards.id, input.id)).returning({
        id: boards.id,
        name: boards.name,
      }),
    );

    await audit(tx, member.userId, {
      action: 'board.removed',
      targetType: 'board',
      targetId: board.id,
      label: board.name,
    });

    return { id: board.id };
  });

const reorder = writes(permission('board.manage'))
  .route({ summary: 'Set the order of boards from a list of their ids' })
  .input(Reorder)
  .output(Reordered)
  .handler(({ input, context: { tx } }) => applyOrder(tx, boards, input.ids));

export const boardProcedures = {
  list,
  counts,
  create,
  update,
  archive: setArchived(true),
  restore: setArchived(false),
  remove,
  reorder,
};
