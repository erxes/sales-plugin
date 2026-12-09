import { escapeLike } from '@erxes/plugin-sdk/filter';
import { and, count, desc, eq, ilike, inArray, sql } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { Tx } from '#/db/client.ts';
import {
  loyaltyAssignmentAwards as awards,
  loyaltyAssignmentRuns as runs,
  loyaltyAssignments as assignments,
} from '#/db/schema/assignments.ts';
import { coupons } from '#/db/schema/coupons.ts';
import { voucherCampaigns, vouchers } from '#/db/schema/vouchers.ts';
import { compileListFilter, type ListFields } from '#/modules/listFilter.ts';
import { columnsOf } from '#/modules/shared.ts';
import type { Owner } from '../schemas.ts';
import { stateSql } from '../vouchers/terms.ts';
import { assignmentColumns, type LoyaltyAssignment } from './assignments.service.ts';
import { runColumns } from './queue.ts';
import type { AssignmentFilters } from './schemas.ts';

// The assignments' reads: the list with what each has given, a run's history and the awards.

/** What the assignments' filter bar narrows by: `subject.<column>` as the UI's fields name them. */
const assignmentFilterFields: ListFields = {
  'subject.title': { expr: assignments.title, type: 'text' },
  'subject.status': { expr: assignments.status, type: 'select' },
  'subject.reward': { expr: assignments.reward, type: 'select' },
  'subject.ownerType': { expr: assignments.ownerType, type: 'select' },
  'subject.schedule': { expr: assignments.schedule, type: 'select' },
  'subject.createdBy': { expr: assignments.createdBy, type: 'member' },
  'subject.createdAt': { expr: assignments.createdAt, type: 'date' },
  'subject.lastRunAt': { expr: assignments.lastRunAt, type: 'date' },
};

/** `(at, id)` before the cursor row's: the next page of a newest-first list. */
const before = (table: PgTable, at: PgColumn, id: PgColumn, cursor: string | undefined) =>
  cursor
    ? sql`(${at}, ${id}) < (select ${at}, ${id} from ${table} where ${id} = ${cursor})`
    : undefined;

/** A page from `rows` fetched one past `limit`: the items and the next page's cursor. */
const pageOf = <T extends { id: string }>(rows: T[], limit: number) => {
  const items = rows.slice(0, limit);

  return { items, nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null };
};

/** Each assignment with how many owners it awarded, skipped and failed. */
export const withTotals = async (tx: Tx, rows: LoyaltyAssignment[]) => {
  const totals = rows.length
    ? await tx
        .select({ assignmentId: awards.assignmentId, status: awards.status, count: count() })
        .from(awards)
        .where(
          inArray(
            awards.assignmentId,
            rows.map(({ id }) => id),
          ),
        )
        .groupBy(awards.assignmentId, awards.status)
    : [];

  const countOf = (id: string, status: (typeof totals)[number]['status']) =>
    totals.find((row) => row.assignmentId === id && row.status === status)?.count ?? 0;

  return rows.map((row) => ({
    ...row,
    awarded: countOf(row.id, 'awarded'),
    skipped: countOf(row.id, 'skipped'),
    failed: countOf(row.id, 'failed'),
  }));
};

/** A page of the assignments the filters match, newest first, with the count of all. */
export const assignmentPage = async (
  tx: Tx,
  userId: string,
  input: AssignmentFilters & { cursor?: string; limit: number },
) => {
  const where = and(
    input.status ? eq(assignments.status, input.status) : undefined,
    input.search ? ilike(assignments.title, `%${escapeLike(input.search)}%`) : undefined,
    compileListFilter(assignmentFilterFields, input.filter, userId),
  );

  const rows = await tx
    .select(assignmentColumns)
    .from(assignments)
    .where(and(where, before(assignments, assignments.createdAt, assignments.id, input.cursor)))
    .orderBy(desc(assignments.createdAt), desc(assignments.id))
    .limit(input.limit + 1);

  const page = pageOf(rows, input.limit);
  const [total] = await tx.select({ count: count() }).from(assignments).where(where);

  return {
    ...page,
    items: await withTotals(tx, page.items),
    totalCount: total?.count ?? 0,
  };
};

/** An assignment's runs, newest first. */
export const runPage = async (
  tx: Tx,
  input: { assignmentId: string; cursor?: string; limit: number },
) =>
  pageOf(
    await tx
      .select(runColumns)
      .from(runs)
      .where(
        and(
          eq(runs.assignmentId, input.assignmentId),
          before(runs, runs.startedAt, runs.id, input.cursor),
        ),
      )
      .orderBy(desc(runs.startedAt), desc(runs.id))
      .limit(input.limit + 1),
    input.limit,
  );

/** An award with the code a coupon reward gave and the state of the voucher a voucher reward gave. */
const awardColumns = { ...columnsOf(awards), couponCode: coupons.code, voucherState: stateSql };

/** An assignment's awards, newest first, with the code or voucher each gave. */
export const awardPage = async (
  tx: Tx,
  input: {
    assignmentId: string;
    runId?: string;
    status?: (typeof awards.$inferSelect)['status'];
    cursor?: string;
    limit: number;
  },
) => {
  const where = and(
    eq(awards.assignmentId, input.assignmentId),
    input.runId ? eq(awards.runId, input.runId) : undefined,
    input.status ? eq(awards.status, input.status) : undefined,
  );

  const rows = await tx
    .select(awardColumns)
    .from(awards)
    .leftJoin(coupons, eq(coupons.id, awards.couponId))
    .leftJoin(vouchers, eq(vouchers.id, awards.voucherId))
    .leftJoin(voucherCampaigns, eq(voucherCampaigns.id, vouchers.campaignId))
    .where(and(where, before(awards, awards.createdAt, awards.id, input.cursor)))
    .orderBy(desc(awards.createdAt), desc(awards.id))
    .limit(input.limit + 1);

  const [total] = await tx.select({ count: count() }).from(awards).where(where);

  return { ...pageOf(rows, input.limit), totalCount: total?.count ?? 0 };
};

/** What one owner got from each assignment, newest first. */
export const ownerAwards = (tx: Tx, owner: Owner, limit: number) =>
  tx
    .select({
      ...awardColumns,
      title: assignments.title,
      reward: assignments.reward,
      programId: assignments.programId,
      points: assignments.points,
    })
    .from(awards)
    .innerJoin(assignments, eq(assignments.id, awards.assignmentId))
    .leftJoin(coupons, eq(coupons.id, awards.couponId))
    .leftJoin(vouchers, eq(vouchers.id, awards.voucherId))
    .leftJoin(voucherCampaigns, eq(voucherCampaigns.id, vouchers.campaignId))
    .where(and(eq(awards.ownerType, owner.ownerType), eq(awards.ownerId, owner.ownerId)))
    .orderBy(desc(awards.createdAt), desc(awards.id))
    .limit(limit);
