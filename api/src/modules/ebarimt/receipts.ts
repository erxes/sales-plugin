import { escapeLike } from '@erxes/plugin-sdk/filter';
import { ORPCError } from '@orpc/server';
import { and, count, desc, eq, ilike, isNotNull, isNull, or, sql, sum } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { ebarimtReceipts } from '#/db/schema/ebarimt.ts';
import { callsCore, reads } from '#/orpc.ts';
import { compileListFilter, type ListFields } from '#/modules/listFilter.ts';
import { columnsOf, CursorPage, found, Id } from '#/modules/shared.ts';
import { taxpayerUrl } from './config.ts';
import { findCompany } from './posapi.ts';
import { queueReturns } from './queue.ts';
import { sendReceipt } from './send.ts';
import { CompanyLookup, ReceiptFilters, ReceiptRow, TaxpayerCompany } from './schemas.ts';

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

/** A till's receipt went to the shop's PosAPI, which sales can't reach: the till acts on it. */
const notTills = (receipt: { issuer: string }, action: string) => {
  if (receipt.issuer === 'till') {
    throw new ORPCError('CONFLICT', {
      message: `The POS till issued this receipt: ${action} at the till`,
    });
  }
};

/** Newest first; `nextCursor` is the id to pass for the next page. */
const list = reads(view)
  .route({
    summary: 'List eBarimt receipts, newest first, searched by number, tax number or buyer, paged',
  })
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
  .route({
    summary: 'Total matching eBarimt receipts by kind and status: count, amount, VAT and city tax',
  })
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
  .route({ summary: 'Get one eBarimt receipt with its returns, newest first' })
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
  .route({
    summary: 'Resend a failed eBarimt receipt, rebuilt from its deal or POS order as it is now',
  })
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

    notTills(receipt, 'send it again from the order');

    const sent = await sendReceipt(member.orgId, receipt.id, 'retry');

    return one(sent.receipt ? [sent.receipt] : []);
  });

/** Returns (cancels) an issued receipt at PosAPI; a failed return is tried again. */
const returnOne = callsCore(manage)
  .route({ summary: 'Return (cancel) an issued eBarimt receipt at PosAPI; cannot be undone' })
  .input(z.object({ id: Id }))
  .output(ReceiptRow)
  .handler(async ({ input, context: { member, inOrg } }) => {
    const [returnId] = await inOrg(async (tx) => {
      const receipt = one(
        await tx.select().from(ebarimtReceipts).where(eq(ebarimtReceipts.id, input.id)),
      );

      if (receipt.kind !== 'put' || receipt.status !== 'success' || receipt.inactiveAt) {
        throw new ORPCError('CONFLICT', {
          message: 'Only an issued, active receipt can be returned',
        });
      }

      notTills(receipt, 'return the order');

      return queueReturns(tx, member.orgId, {
        contentType: receipt.contentType,
        contentId: receipt.contentId,
        key: 'manual',
        userId: member.userId,
        receiptId: receipt.id,
      });
    });

    if (!returnId) throw new ORPCError('BAD_REQUEST', { message: 'eBarimt is off' });

    const { receipt } = await sendReceipt(member.orgId, returnId, 'retry');

    return one(receipt ? [receipt] : []);
  });

/** A company's tax number and name from its registration or tax number. */
const lookupCompany = callsCore(view)
  .route({
    summary: 'Look up a company at the tax office by registration or tax number, with its name',
  })
  .input(CompanyLookup)
  .output(TaxpayerCompany)
  .handler(async ({ input, context: { inOrg } }) =>
    findCompany(await inOrg(taxpayerUrl), input.no),
  );

export const receiptProcedures = {
  receipts: list,
  receiptTotals: totals,
  receipt: get,
  resend,
  returnReceipt: returnOne,
  findCompany: lookupCompany,
};
