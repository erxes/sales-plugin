import { escapeLike } from '@erxes/plugin-sdk/filter';
import { randomUUID } from 'node:crypto';
import { ORPCError } from '@orpc/server';
import { and, count, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { deals } from '#/db/schema/deals.ts';
import { erkhetStageConfigs, erkhetSyncLogs } from '#/db/schema/erkhet.ts';
import { posOrders } from '#/db/schema/pos.ts';
import { callsCore, reads, readsCore } from '#/orpc.ts';
import { compileListFilter, type ListFields } from '#/modules/listFilter.ts';
import { columnsOf, CountedCursorPage, found, Id } from '#/modules/shared.ts';
import { ACTIONS } from './documents.ts';
import { type QueuedLog, queueAll, runSync } from './sync.ts';
import { checkSynced, remainders } from './stock.ts';
import { RemaindersInput, SyncLogFilters, SyncLogRow } from './schemas.ts';

const view = permission('erkhet.view');
const manage = permission('erkhet.manage');
const columns = columnsOf(erkhetSyncLogs);
const DealIds = z.array(Id).min(1).max(100);

/** What the sync history's filter bar narrows by: `subject.<column>` as the UI's fields name them. */
const syncLogFilterFields: ListFields = {
  'subject.status': { expr: erkhetSyncLogs.status, type: 'select' },
  'subject.contentType': { expr: erkhetSyncLogs.contentType, type: 'select' },
  'subject.action': { expr: erkhetSyncLogs.action, type: 'text' },
  'subject.error': { expr: erkhetSyncLogs.error, type: 'text' },
  'subject.createdAt': { expr: erkhetSyncLogs.createdAt, type: 'date' },
};

const conditions = (filters: SyncLogFilters, userId: string) => {
  const search = filters.search ? `%${escapeLike(filters.search)}%` : undefined;

  return and(
    filters.contentType ? eq(erkhetSyncLogs.contentType, filters.contentType) : undefined,
    filters.contentId ? eq(erkhetSyncLogs.contentId, filters.contentId) : undefined,
    filters.status ? eq(erkhetSyncLogs.status, filters.status) : undefined,
    search
      ? or(
          ilike(erkhetSyncLogs.error, search),
          ilike(erkhetSyncLogs.action, search),
          ilike(erkhetSyncLogs.contentId, search),
          ilike(sql`${erkhetSyncLogs.request}::text`, search),
          ilike(sql`${erkhetSyncLogs.response}::text`, search),
        )
      : undefined,
    compileListFilter(syncLogFilterFields, filters.filter, userId),
  );
};

/**
 * What went to Erkhet, newest first; `nextCursor` is the id to pass for the next page, and
 * `totalCount` counts every match.
 */
const list = reads(view)
  .route({
    summary: 'List what went to Erkhet, newest first, searched by error, action or payload, paged',
  })
  .input(
    SyncLogFilters.extend({ cursor: Id.optional(), limit: z.int().min(1).max(100).default(30) }),
  )
  .output(CountedCursorPage(SyncLogRow))
  .handler(async ({ input: { cursor, limit, ...filters }, context: { tx, member } }) => {
    const where = conditions(filters, member.userId);

    const after = cursor
      ? sql`(${erkhetSyncLogs.createdAt}, ${erkhetSyncLogs.id}) < (select created_at, id from ${erkhetSyncLogs} where id = ${cursor})`
      : undefined;

    const rows = await tx
      .select(columns)
      .from(erkhetSyncLogs)
      .where(and(where, after))
      .orderBy(desc(erkhetSyncLogs.createdAt), desc(erkhetSyncLogs.id))
      .limit(limit + 1);

    const [total] = await tx.select({ count: count() }).from(erkhetSyncLogs).where(where);
    const items = rows.slice(0, limit);

    return {
      items,
      nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null,
      totalCount: total?.count ?? 0,
    };
  });

const get = reads(view)
  .route({ summary: 'Get one Erkhet sync log with its request and response' })
  .input(z.object({ id: Id }))
  .output(SyncLogRow)
  .handler(async ({ input, context: { tx } }) =>
    found('sync log')(
      await tx.select(columns).from(erkhetSyncLogs).where(eq(erkhetSyncLogs.id, input.id)),
    ),
  );

/** Sends a failed document again, built from the deal or POS order as it is now. */
const retry = callsCore(manage)
  .route({
    summary: 'Resend a failed Erkhet document, rebuilt from its deal or POS order as it is now',
  })
  .input(z.object({ id: Id }))
  .output(SyncLogRow)
  .handler(async ({ input, context: { member, inOrg } }) => {
    found('sync log')(
      await inOrg((tx) =>
        tx
          .select({ id: erkhetSyncLogs.id })
          .from(erkhetSyncLogs)
          .where(eq(erkhetSyncLogs.id, input.id)),
      ),
    );

    const { log } = await runSync(member.orgId, input.id, 'retry');

    if (!log) {
      throw new ORPCError('CONFLICT', { message: 'It went to Erkhet already, or is going now' });
    }

    const { orgId: _orgId, ...row } = log;

    return row;
  });

const Outcome = z.object({
  success: z.array(z.string()),
  failed: z.array(z.string()),
  skipped: z.array(z.string()),
});

type Outcome = z.infer<typeof Outcome>;

/** Sends each queued log; what Erkhet took, and what it didn't. */
const tally = async (orgId: string, queued: QueuedLog[], skipped: string[]): Promise<Outcome> => {
  const sent = await Promise.all(
    queued.map(async ({ contentId, logId }) => ({
      contentId,
      ok: logId ? (await runSync(orgId, logId, 'send')).log?.status === 'success' : false,
    })),
  );

  return {
    success: sent.filter((one) => one.ok).map((one) => one.contentId),
    failed: sent.filter((one) => !one.ok).map((one) => one.contentId),
    skipped,
  };
};

const manualKey = (contentType: string, id: string) =>
  `${contentType}:${id}:manual:${randomUUID()}`;

/**
 * Sends deals to Erkhet as the stage would on entry: `stageId`'s setting, or
 * that of the stage each deal is in. A deal without a setting is skipped.
 */
const syncDeals = callsCore(manage)
  .route({
    summary: 'Send up to 100 deals to Erkhet by their stage setting; others are skipped',
  })
  .input(z.object({ dealIds: DealIds, stageId: Id.optional() }))
  .output(Outcome)
  .handler(async ({ input, context: { member, inOrg } }) => {
    const { queued, skipped } = await inOrg(async (tx) => {
      const rows = await tx
        .select({ id: deals.id, stageId: deals.stageId })
        .from(deals)
        .where(inArray(deals.id, input.dealIds));

      const configs = await tx
        .select({ stageId: erkhetStageConfigs.stageId, kind: erkhetStageConfigs.kind })
        .from(erkhetStageConfigs);

      const kindOf = new Map(configs.map((config) => [config.stageId, config.kind]));

      const entries = rows.flatMap((deal) => {
        const stageId = input.stageId ?? deal.stageId;
        const kind = kindOf.get(stageId);

        return kind
          ? [
              {
                key: manualKey('deal', deal.id),
                contentType: 'deal' as const,
                contentId: deal.id,
                stageId,
                action: ACTIONS[kind],
                createdBy: member.userId,
              },
            ]
          : [];
      });

      return {
        queued: await queueAll(tx, entries),
        skipped: input.dealIds.filter((id) => !entries.some((entry) => entry.contentId === id)),
      };
    });

    return tally(member.orgId, queued, skipped);
  });

/** Sends paid POS orders to Erkhet again: their sale, or their return once returned. */
const syncOrders = callsCore(manage)
  .route({
    summary: 'Send up to 100 paid or returned POS orders to Erkhet again as a sale or a return',
  })
  .input(z.object({ orderIds: DealIds }))
  .output(Outcome)
  .handler(async ({ input, context: { member, inOrg } }) => {
    const { queued, skipped } = await inOrg(async (tx) => {
      const rows = await tx
        .select({ id: posOrders.id, status: posOrders.status, paidAt: posOrders.paidAt })
        .from(posOrders)
        .where(inArray(posOrders.id, input.orderIds));

      const entries = rows
        .filter((row) => row.paidAt !== null || row.status === 'return')
        .map((order) => ({
          key: manualKey('pos_order', order.id),
          contentType: 'pos_order' as const,
          contentId: order.id,
          action: order.status === 'return' ? ACTIONS.return : ACTIONS.sale,
          createdBy: member.userId,
        }));

      return {
        queued: await queueAll(tx, entries),
        skipped: input.orderIds.filter((id) => !entries.some((entry) => entry.contentId === id)),
      };
    });

    return tally(member.orgId, queued, skipped);
  });

export const erkhetSyncProcedures = {
  syncLogs: list,
  syncLog: get,
  retry,
  syncDeals,
  syncOrders,
  checkSynced: readsCore(view)
    .route({
      summary: 'Ask Erkhet whether it has the documents of up to 100 deals or POS orders, by id',
    })
    .input(z.object({ ids: DealIds }))
    .output(
      z.array(
        z.object({
          id: z.string(),
          synced: z.boolean(),
          date: z.string().nullable(),
          billNumber: z.string().nullable(),
          customer: z.string().nullable(),
        }),
      ),
    )
    .handler(({ input, context: { member } }) => checkSynced(member.orgId, input.ids)),
  remainders: readsCore(view, permission('deal.view'), permission('pos.view'))
    .route({
      summary: "Get products' Erkhet stock, total and per account and location (a POS's or given)",
    })
    .input(RemaindersInput)
    .output(
      z.array(
        z.object({
          productId: z.string(),
          code: z.string().nullable(),
          remainder: z.number(),
          remainders: z.array(
            z.object({ account: z.string(), location: z.string(), remainder: z.number() }),
          ),
        }),
      ),
    )
    .handler(({ input, context: { member } }) => remainders(member.orgId, input)),
};
