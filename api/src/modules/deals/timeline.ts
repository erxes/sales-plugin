import { ORPCError } from '@orpc/server';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { deals, TIME_TRACK_STATUSES, type TimeTrack } from '#/db/schema/deals.ts';
import { pipelines, stages } from '#/db/schema/pipelines.ts';
import { reads, writes } from '#/orpc.ts';
import { assertStageAllows, visibleDeals } from '#/modules/pipelines/visibility.ts';
import { found, Id, notFound } from '#/modules/shared.ts';
import { dealColumns, dealFor } from './deals.service.ts';
import { dealConditions } from './list.ts';
import { Deal, DealFilters } from './schemas.ts';

const one = found('deal');
const view = permission('deal.view');

/** At most this many deals on one timeline. */
const TIMELINE_MAX = 1000;

/** The deals on a pipeline's timeline (Gantt view): dated ones first, by start. */
const timeline = reads(view)
  .route({
    summary: 'List up to 1000 filtered deals for the timeline view, dated ones first by start date',
  })
  .input(DealFilters)
  .output(
    z.object({
      data: z.array(
        Deal.pick({
          id: true,
          name: true,
          number: true,
          stageId: true,
          startDate: true,
          closeDate: true,
          isComplete: true,
          assignedUserIds: true,
          relations: true,
        }),
      ),
      /** More deals match than the timeline shows. */
      truncated: z.boolean(),
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const rows = await tx
      .select({
        id: deals.id,
        name: deals.name,
        number: deals.number,
        stageId: deals.stageId,
        startDate: deals.startDate,
        closeDate: deals.closeDate,
        isComplete: deals.isComplete,
        assignedUserIds: deals.assignedUserIds,
        relations: deals.relations,
      })
      .from(deals)
      .innerJoin(stages, eq(stages.id, deals.stageId))
      .innerJoin(pipelines, eq(pipelines.id, stages.pipelineId))
      .where(dealConditions(member, input))
      .orderBy(sql`${deals.startDate} asc nulls last`, asc(deals.createdAt), asc(deals.id))
      .limit(TIMELINE_MAX + 1);

    return { data: rows.slice(0, TIMELINE_MAX), truncated: rows.length > TIMELINE_MAX };
  });

const TimelineItem = z
  .object({
    id: Id,
    startDate: z.coerce.date().nullable(),
    closeDate: z.coerce.date().nullable(),
    /** The deals it waits for: the timeline draws an arrow from each. */
    dependsOn: z.array(Id).max(50).optional(),
  })
  .refine(
    (item) => !item.startDate || !item.closeDate || item.startDate <= item.closeDate,
    'The start is after the close date',
  );

/** Saves what the timeline changed: dates dragged, and which deals wait for which. */
const saveTimeline = writes(permission('deal.manage'))
  .route({
    summary: "Save up to 200 deals' start and close dates and which deals each one waits for",
  })
  .input(z.object({ items: z.array(TimelineItem).min(1).max(200) }))
  .output(z.object({ updated: z.number() }))
  .handler(async ({ input: { items }, context: { tx, member } }) => {
    const ids = [...new Set(items.map((item) => item.id))];
    const linked = [...new Set(items.flatMap((item) => item.dependsOn ?? []))];

    const editable = await tx
      .select({ id: deals.id, canEdit: stages.canEditMemberIds })
      .from(deals)
      .innerJoin(stages, eq(stages.id, deals.stageId))
      .innerJoin(pipelines, eq(pipelines.id, stages.pipelineId))
      .where(and(inArray(deals.id, [...new Set([...ids, ...linked])]), visibleDeals(member)));

    const seen = new Map(editable.map((row) => [row.id, row.canEdit]));

    for (const id of [...ids, ...linked]) {
      if (!seen.has(id)) throw notFound('deal');
    }

    for (const id of ids) assertStageAllows(member, seen.get(id) ?? [], 'edit deals in');

    if (items.some((item) => item.dependsOn?.includes(item.id))) {
      throw new ORPCError('BAD_REQUEST', { message: 'A deal cannot wait for itself' });
    }

    const updates = items.map((item) =>
      tx
        .update(deals)
        .set({
          startDate: item.startDate,
          closeDate: item.closeDate,
          ...(item.dependsOn && {
            relations: [...new Set(item.dependsOn)].map((dealId) => ({ dealId })),
          }),
          updatedBy: member.userId,
        })
        .where(eq(deals.id, item.id)),
    );

    await Promise.all(updates);

    return { updated: items.length };
  });

const TimeAction = z.enum(['start', 'pause', 'stop', 'complete']);

type TimeAction = z.infer<typeof TimeAction>;

const STATUS_AFTER = {
  start: TIME_TRACK_STATUSES[0],
  pause: TIME_TRACK_STATUSES[1],
  stop: TIME_TRACK_STATUSES[2],
  complete: TIME_TRACK_STATUSES[3],
} as const satisfies Record<TimeAction, TimeTrack['status']>;

/** Seconds of the run in progress. */
const running = (track: TimeTrack | null, now: Date) =>
  track?.startedAt
    ? Math.max(0, Math.round((now.getTime() - new Date(track.startedAt).getTime()) / 1000))
    : 0;

/**
 * The tracker after an action, or after correcting the total by hand (`spentSeconds`): a
 * correction while running restarts the run from now.
 */
const nextTrack = (
  track: TimeTrack | null,
  now: Date,
  change: { action?: TimeAction; spentSeconds?: number },
): TimeTrack => {
  const isRunning = Boolean(track?.startedAt);
  const runs = change.action ? change.action === 'start' : isRunning;

  if (runs) {
    const corrected = change.spentSeconds !== undefined;

    return {
      status: STATUS_AFTER.start,
      spentSeconds: change.spentSeconds ?? track?.spentSeconds ?? 0,
      startedAt: isRunning && !corrected && track?.startedAt ? track.startedAt : now.toISOString(),
    };
  }

  return {
    status: change.action ? STATUS_AFTER[change.action] : (track?.status ?? STATUS_AFTER.stop),
    spentSeconds: change.spentSeconds ?? (track?.spentSeconds ?? 0) + running(track, now),
    startedAt: null,
  };
};

const Now = z.object({ now: z.coerce.date() });

/**
 * The deal's time tracker. `start` runs the clock; `pause`, `stop` and `complete` add the
 * run to the time spent. `spentSeconds` corrects the total by hand. The server's clock
 * counts, so two browsers can't disagree.
 */
const trackTime = writes(permission('deal.track_time'))
  .route({
    summary: "Start, pause, stop or complete a deal's time tracker, or set its total in seconds",
  })
  .input(
    z
      .object({
        id: Id,
        action: TimeAction.optional(),
        spentSeconds: z
          .int()
          .min(0)
          .max(100 * 365 * 86_400)
          .optional(),
      })
      .refine((value) => value.action || value.spentSeconds !== undefined, 'Nothing to change'),
  )
  .output(Deal)
  .handler(async ({ input, context: { tx, member } }) => {
    const { deal, stage } = await dealFor(tx, member, input.id);

    assertStageAllows(member, stage.canEditMemberIds, 'edit deals in');

    // The database's clock: browsers' clocks differ.
    const { rows } = await tx.execute(sql`select clock_timestamp() as now`);
    const { now } = Now.parse(rows[0]);

    return one(
      await tx
        .update(deals)
        .set({ timeTrack: nextTrack(deal.timeTrack, now, input), updatedBy: member.userId })
        .where(eq(deals.id, deal.id))
        .returning(dealColumns),
    );
  });

export const timelineProcedures = { timeline, saveTimeline, trackTime };
