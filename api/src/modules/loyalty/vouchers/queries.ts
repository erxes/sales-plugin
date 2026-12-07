import { escapeLike, FilterParam } from '@erxes/plugin-sdk/filter';
import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  notExists,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { OWNER_TYPES } from '#/db/schema/loyalty.ts';
import {
  VOUCHER_TYPES,
  voucherCampaigns,
  voucherHistory,
  vouchers,
  voucherUses,
} from '#/db/schema/vouchers.ts';
import { compileListFilter, type ListFields } from '#/modules/listFilter.ts';
import { columnsOf, found, Id } from '#/modules/shared.ts';
import { matchingOwners } from '../owners.ts';
import { VoucherState } from './schemas.ts';
import { expiresAtSql, stateSql, voucherColumns } from './terms.ts';

// How the voucher procedures read: a list's filters and pages, one voucher with its uses and
// history, and which vouchers can still be deleted.

export const VoucherFilters = z.object({
  /** Text core matches against owners' names and contacts, or part of a campaign's title. */
  search: z.string().trim().max(200).optional(),
  campaignId: Id.optional(),
  /** An owner's vouchers: their type and id. */
  ownerType: z.enum(OWNER_TYPES).optional(),
  ownerId: Id.optional(),
  /** As the screens show it: `expired` is an open voucher past its end. */
  state: VoucherState.optional(),
  voucherType: z.enum(VOUCHER_TYPES).optional(),
  /** Open vouchers that stop working within this many days. */
  expiresWithin: z.int().min(1).max(3650).optional(),
  /** The filter bar's conditions on the fields in `voucherFilterFields`. */
  filter: FilterParam.optional(),
});

type VoucherFilters = z.infer<typeof VoucherFilters>;

/** What the vouchers' filter bar narrows by: `subject.<field>` as the UI names them. */
const voucherFilterFields: ListFields = {
  'subject.campaignId': { expr: vouchers.campaignId, type: 'select' },
  'subject.state': { expr: stateSql, type: 'select' },
  'subject.voucherType': { expr: vouchers.voucherType, type: 'select' },
  'subject.ownerType': { expr: vouchers.ownerType, type: 'select' },
  'subject.source': { expr: vouchers.source, type: 'select' },
  'subject.expiresAt': { expr: expiresAtSql, type: 'date' },
  'subject.createdAt': { expr: vouchers.createdAt, type: 'date' },
  'subject.usedAt': { expr: vouchers.usedAt, type: 'date' },
};

/**
 * The search as a condition: the vouchers of a campaign whose title holds it, or of the owners
 * core matches by name, email or phone (of the filters' owner type alone, when they name one).
 * Core is asked before the transaction opens.
 */
export const searchCondition = async (orgId: string, filters: VoucherFilters) => {
  const { search } = filters;

  if (!search) return undefined;

  const types = filters.ownerType ? [filters.ownerType] : OWNER_TYPES;

  const owners = await Promise.all(
    types.map(async (type) => ({ type, ids: await matchingOwners(orgId, type, search) })),
  );

  return or(
    ilike(voucherCampaigns.title, `%${escapeLike(search)}%`),
    ...owners
      .filter(({ ids }) => ids.length)
      .map(({ type, ids }) => and(eq(vouchers.ownerType, type), inArray(vouchers.ownerId, ids))),
  );
};

const conditions = (userId: string, filters: VoucherFilters, search: SQL | undefined) =>
  and(
    search,
    filters.campaignId ? eq(vouchers.campaignId, filters.campaignId) : undefined,
    filters.ownerType ? eq(vouchers.ownerType, filters.ownerType) : undefined,
    filters.ownerId ? eq(vouchers.ownerId, filters.ownerId) : undefined,
    filters.state ? eq(stateSql, filters.state) : undefined,
    filters.voucherType ? eq(vouchers.voucherType, filters.voucherType) : undefined,
    filters.expiresWithin
      ? and(
          inArray(vouchers.status, ['new', 'held']),
          sql`${expiresAtSql} between now() and now() + make_interval(days => ${filters.expiresWithin})`,
        )
      : undefined,
    compileListFilter(voucherFilterFields, filters.filter, userId),
  );

const withCampaign = eq(voucherCampaigns.id, vouchers.campaignId);

/**
 * A page of the vouchers the filters and the search (`searchCondition`) match, newest first, and
 * the condition it used.
 */
export const pageOf = async (
  tx: Tx,
  userId: string,
  { cursor, limit, ...filters }: VoucherFilters & { cursor?: string; limit: number },
  search: SQL | undefined,
) => {
  const where = conditions(userId, filters, search);

  const after = cursor
    ? sql`(${vouchers.createdAt}, ${vouchers.id}) < (select created_at, id from ${vouchers} where id = ${cursor})`
    : undefined;

  const rows = await tx
    .select(voucherColumns)
    .from(vouchers)
    .innerJoin(voucherCampaigns, withCampaign)
    .where(and(where, after))
    .orderBy(desc(vouchers.createdAt), desc(vouchers.id))
    .limit(limit + 1);

  const items = rows.slice(0, limit);

  return {
    items,
    nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null,
    where,
  };
};

/** How many vouchers match `where`. */
export const countOf = async (tx: Tx, where: SQL | undefined) => {
  const [total] = await tx
    .select({ count: count() })
    .from(vouchers)
    .innerJoin(voucherCampaigns, withCampaign)
    .where(where);

  return total?.count ?? 0;
};

/** One voucher as the screens show it, or NOT_FOUND. */
export const rowOf = async (tx: Tx, id: string) =>
  found('voucher')(
    await tx
      .select(voucherColumns)
      .from(vouchers)
      .innerJoin(voucherCampaigns, withCampaign)
      .where(eq(vouchers.id, id)),
  );

/** The voucher with its uses and its history, oldest first. */
export const detailOf = async (tx: Tx, id: string) => {
  const voucher = await rowOf(tx, id);

  // One after the other: the transaction holds one connection.
  const { coveredProductIds: _covered, ...useColumns } = columnsOf(voucherUses);

  const uses = await tx
    .select(useColumns)
    .from(voucherUses)
    .where(eq(voucherUses.voucherId, id))
    .orderBy(asc(voucherUses.createdAt), asc(voucherUses.id));

  const history = await tx
    .select(columnsOf(voucherHistory))
    .from(voucherHistory)
    .where(eq(voucherHistory.voucherId, id))
    .orderBy(asc(voucherHistory.createdAt), asc(voucherHistory.id));

  return { ...voucher, uses, history };
};

/**
 * Deletes, with their history, the vouchers nothing ever used (new, and no sale's use), and
 * names the ones it kept. They are locked first, so a sale taking one meanwhile keeps it.
 */
export const removeUnused = async (tx: Tx, ids: string[]) => {
  const candidates = await tx
    .select({
      id: vouchers.id,
      title: voucherCampaigns.title,
      ownerType: vouchers.ownerType,
      ownerId: vouchers.ownerId,
      source: vouchers.source,
    })
    .from(vouchers)
    .innerJoin(voucherCampaigns, withCampaign)
    .where(inArray(vouchers.id, ids))
    .for('update', { of: vouchers });

  if (!candidates.length) return { removed: [], kept: [] };

  // Read once locked: a use a sale added meanwhile has committed by now.
  const deleted = await tx
    .delete(vouchers)
    .where(
      and(
        inArray(
          vouchers.id,
          candidates.map((row) => row.id),
        ),
        eq(vouchers.status, 'new'),
        notExists(
          tx
            .select({ id: voucherUses.id })
            .from(voucherUses)
            .where(eq(voucherUses.voucherId, vouchers.id)),
        ),
      ),
    )
    .returning({ id: vouchers.id });

  const gone = new Set(deleted.map((row) => row.id));

  return {
    removed: candidates.filter((row) => gone.has(row.id)),
    kept: candidates.filter((row) => !gone.has(row.id)).map((row) => row.id),
  };
};
