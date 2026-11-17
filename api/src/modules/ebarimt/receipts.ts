import { escapeLike } from '@erxes/plugin-sdk/filter';
import { ORPCError } from '@orpc/server';
import { and, count, desc, eq, ilike, isNotNull, isNull, or, sql, sum } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { ebarimtReceipts, ebarimtSettings } from '#/db/schema/ebarimt.ts';
import { callsCore, reads } from '#/orpc.ts';
import { compileListFilter, type ListFields } from '#/modules/listFilter.ts';
import { columnsOf, CursorPage, found, Id, notFound } from '#/modules/shared.ts';
import { issueDealReceipt } from './deal-receipts.ts';
import { issuePosReceipt } from './pos-receipts.ts';
import { findCompany } from './posapi.ts';
import { returnReceipts } from './return.ts';
import { ReceiptFilters, ReceiptRow, TAXPAYER_URL } from './schemas.ts';

const view = permission('ebarimt.view');
const manage = permission('ebarimt.manage');
const columns = columnsOf(ebarimtReceipts);
const one = found('receipt');

/** What the receipts' filter bar narrows by: `subject.<column>` as the UI's fields name them. */
const receiptFilterFields: ListFields = {
  'subject.status': { expr: ebarimtReceipts.status, type: 'select' },
  'subject.contentType': { expr: ebarimtReceipts.contentType, type: 'select' },
  'subject.kind': { expr: ebarimtReceipts.kind, type: 'select' },
  'subject.type': { expr: ebarimtReceipts.type, type: 'select' },
  'subject.number': { expr: ebarimtReceipts.number, type: 'text' },
  'subject.customerTin': { expr: ebarimtReceipts.customerTin, type: 'text' },
  'subject.customerName': { expr: ebarimtReceipts.customerName, type: 'text' },
  'subject.totalAmount': { expr: ebarimtReceipts.totalAmount, type: 'number' },
  'subject.createdAt': { expr: ebarimtReceipts.createdAt, type: 'date' },
};

const conditions = (filters: ReceiptFilters, userId: string) => {
  const search = filters.search ? `%${escapeLike(filters.search)}%` : undefined;

  return and(
    filters.contentType ? eq(ebarimtReceipts.contentType, filters.contentType) : undefined,
    filters.contentId ? eq(ebarimtReceipts.contentId, filters.contentId) : undefined,
    filters.kind ? eq(ebarimtReceipts.kind, filters.kind) : undefined,
    filters.status ? eq(ebarimtReceipts.status, filters.status) : undefined,
    filters.active === undefined
      ? undefined
      : filters.active
        ? isNull(ebarimtReceipts.inactiveAt)
        : isNotNull(ebarimtReceipts.inactiveAt),
    search
      ? or(
          ilike(ebarimtReceipts.number, search),
          ilike(ebarimtReceipts.billId, search),
          ilike(ebarimtReceipts.customerTin, search),
          ilike(ebarimtReceipts.customerName, search),
        )
      : undefined,
    compileListFilter(receiptFilterFields, filters.filter, userId),
  );
};

/** Newest first; `nextCursor` is the id to pass for the next page. */
const list = reads(view)
  .input(
    ReceiptFilters.extend({ cursor: Id.optional(), limit: z.int().min(1).max(100).default(30) }),
  )
  .output(CursorPage(ReceiptRow))
  .handler(async ({ input: { cursor, limit, ...filters }, context: { tx, member } }) => {
    const after = cursor
      ? sql`(${ebarimtReceipts.createdAt}, ${ebarimtReceipts.id}) < (select created_at, id from ${ebarimtReceipts} where id = ${cursor})`
      : undefined;

    const rows = await tx
      .select(columns)
      .from(ebarimtReceipts)
      .where(and(conditions(filters, member.userId), after))
      .orderBy(desc(ebarimtReceipts.createdAt), desc(ebarimtReceipts.id))
      .limit(limit + 1);

    const items = rows.slice(0, limit);

    return { items, nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null };
  });

/** Count and amounts of the receipts the filters match, by kind and status. */
const totals = reads(view)
  .input(ReceiptFilters)
  .output(
    z.array(
      ReceiptRow.pick({ kind: true, status: true }).extend({
        receipts: z.number(),
        totalAmount: z.number(),
        totalVat: z.number(),
        totalCityTax: z.number(),
      }),
    ),
  )
  .handler(({ input, context: { tx, member } }) =>
    tx
      .select({
        kind: ebarimtReceipts.kind,
        status: ebarimtReceipts.status,
        receipts: count(ebarimtReceipts.id),
        totalAmount: sum(ebarimtReceipts.totalAmount).mapWith(Number),
        totalVat: sum(ebarimtReceipts.totalVat).mapWith(Number),
        totalCityTax: sum(ebarimtReceipts.totalCityTax).mapWith(Number),
      })
      .from(ebarimtReceipts)
      .where(conditions(input, member.userId))
      .groupBy(ebarimtReceipts.kind, ebarimtReceipts.status),
  );

/** A receipt with its returns. */
const get = reads(view)
  .input(z.object({ id: Id }))
  .output(ReceiptRow.extend({ returns: z.array(ReceiptRow) }))
  .handler(async ({ input, context: { tx } }) => {
    const receipt = one(
      await tx.select(columns).from(ebarimtReceipts).where(eq(ebarimtReceipts.id, input.id)),
    );

    const returns = await tx
      .select(columns)
      .from(ebarimtReceipts)
      .where(eq(ebarimtReceipts.returnOfId, receipt.id))
      .orderBy(desc(ebarimtReceipts.createdAt));

    return { ...receipt, returns };
  });

/** Sends a failed receipt again, rebuilt from the deal or POS order as it is now. */
const resend = callsCore(manage)
  .input(z.object({ id: Id }))
  .output(ReceiptRow)
  .handler(async ({ input, context: { member, inOrg } }) => {
    const receipt = one(
      await inOrg((tx) =>
        tx.select().from(ebarimtReceipts).where(eq(ebarimtReceipts.id, input.id)),
      ),
    );

    if (receipt.kind !== 'put' || receipt.status !== 'failed') {
      throw new ORPCError('CONFLICT', { message: 'Only a failed receipt can be sent again' });
    }

    const sent =
      receipt.contentType === 'pos_order'
        ? await issuePosReceipt(member.orgId, {
            orderId: receipt.contentId,
            key: receipt.key,
            userId: member.userId,
          })
        : receipt.stageId &&
          (await issueDealReceipt(member.orgId, {
            dealId: receipt.contentId,
            stageId: receipt.stageId,
            key: receipt.key,
            userId: member.userId,
          }));

    if (!sent) {
      throw new ORPCError('BAD_REQUEST', { message: 'eBarimt is off for this sale' });
    }

    return sent;
  });

/** Returns (cancels) an issued receipt at PosAPI. */
const returnOne = callsCore(manage)
  .input(z.object({ id: Id }))
  .output(ReceiptRow)
  .handler(async ({ input, context: { member, inOrg } }) => {
    const receipt = one(
      await inOrg((tx) =>
        tx.select().from(ebarimtReceipts).where(eq(ebarimtReceipts.id, input.id)),
      ),
    );

    if (receipt.kind !== 'put' || receipt.status !== 'success' || receipt.inactiveAt) {
      throw new ORPCError('CONFLICT', {
        message: 'Only an issued, active receipt can be returned',
      });
    }

    const [returned] = await returnReceipts(member.orgId, {
      contentType: receipt.contentType,
      contentId: receipt.contentId,
      key: 'manual',
      userId: member.userId,
      receiptId: receipt.id,
    });

    if (!returned) throw notFound('receipt to return');

    return returned;
  });

/** A company's tax number and name from its registration or tax number. */
const lookupCompany = callsCore(view)
  .input(z.object({ no: z.string().trim().min(7).max(20) }))
  .output(z.object({ tin: z.string(), name: z.string().nullable() }))
  .handler(async ({ input, context: { inOrg } }) => {
    const [settings] = await inOrg((tx) =>
      tx.select({ url: ebarimtSettings.checkTaxpayerUrl }).from(ebarimtSettings),
    );

    return findCompany(settings?.url ?? TAXPAYER_URL, input.no);
  });

export const receiptProcedures = {
  receipts: list,
  receiptTotals: totals,
  receipt: get,
  resend,
  returnReceipt: returnOne,
  findCompany: lookupCompany,
};
