import { and, asc, desc, eq, isNotNull, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { EVENTS, TIMELINE_OF } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { publishEvent, subjectOf } from '#/db/core-functions.ts';
import {
  type CONTENT_TYPES,
  ebarimtProductGroups,
  ebarimtProductRules,
  ebarimtReceipts,
} from '#/db/schema/ebarimt.ts';
import { categoryTree, lookupProducts } from '#/modules/deals/catalog.ts';
import { logger } from '#/logger.ts';
import {
  type BuiltReceipt,
  type Buyer,
  buildReceipts,
  type ProductInfo,
  type ReceiptContent,
} from './build.ts';
import { type BuyerSource, findBuyer } from './buyer.ts';
import { type ReceiptConfig, receiptConfig } from './config.ts';
import { putReceipt } from './posapi.ts';

export type Receipt = typeof ebarimtReceipts.$inferSelect;

/** A sale to issue a receipt for. `key` names the sale event: the same key issues once. */
export interface IssueRequest {
  contentType: (typeof CONTENT_TYPES)[number];
  contentId: string;
  key: string;
  /** The deal stage that issues it; null: the organisation's settings alone. */
  stageId: string | null;
  userId: string | null;
  currency: string;
  content: ReceiptContent & BuyerSource;
}

/** A receipt still pending after this long was interrupted, and may be claimed again. */
const STUCK = sql`now() - interval '2 minutes'`;

const describe = (error: unknown) =>
  error instanceof Error ? error.message : 'The receipt could not be built';

/** Active: issued, and not returned or replaced since. */
export const activeReceipts = (contentType: Receipt['contentType'], contentId: string) =>
  and(
    eq(ebarimtReceipts.contentType, contentType),
    eq(ebarimtReceipts.contentId, contentId),
    eq(ebarimtReceipts.kind, 'put'),
    eq(ebarimtReceipts.status, 'success'),
    isNotNull(ebarimtReceipts.billId),
    isNull(ebarimtReceipts.inactiveAt),
  );

/** On a key taken before: take a failed or stuck receipt back as pending, else leave it. */
export const retry = {
  set: { status: 'pending' as const, error: null, updatedAt: sql`now()` },
  setWhere: or(
    eq(ebarimtReceipts.status, 'failed'),
    and(eq(ebarimtReceipts.status, 'pending'), lt(ebarimtReceipts.updatedAt, STUCK)),
  ),
};

/** Inserts the receipt as pending, or takes back a failed or stuck one; null when it is taken. */
const claim = async (tx: Tx, orgId: string, request: IssueRequest) => {
  const [claimed] = await tx
    .insert(ebarimtReceipts)
    .values({
      orgId,
      key: request.key,
      kind: 'put',
      contentType: request.contentType,
      contentId: request.contentId,
      stageId: request.stageId,
      number: request.content.number,
      createdBy: request.userId,
    })
    .onConflictDoUpdate({
      target: [ebarimtReceipts.orgId, ebarimtReceipts.key],
      ...retry,
    })
    .returning();

  return claimed ?? null;
};

const prepare = (orgId: string, request: IssueRequest) =>
  withOrg(orgId, async (tx) => {
    const config = await receiptConfig(tx, request.stageId);
    const claimed = config && (await claim(tx, orgId, request));

    if (!config || !claimed) return null;

    const [previous] = await tx
      .select()
      .from(ebarimtReceipts)
      .where(
        and(
          activeReceipts(request.contentType, request.contentId),
          ne(ebarimtReceipts.id, claimed.id),
        ),
      )
      .orderBy(desc(ebarimtReceipts.createdAt))
      .limit(1);

    return {
      config,
      claimed,
      previous: previous ?? null,
      rules: await tx
        .select()
        .from(ebarimtProductRules)
        .orderBy(asc(ebarimtProductRules.createdAt)),
      groups: await tx
        .select()
        .from(ebarimtProductGroups)
        .where(eq(ebarimtProductGroups.active, true))
        .orderBy(asc(ebarimtProductGroups.order)),
    };
  });

/** Core's products on the lines, with each one's category and its ancestors. */
const productsOf = async (orgId: string, lines: ReceiptContent['lines'], categories: boolean) => {
  const ids = lines.flatMap((line) => (line.productId ? [line.productId] : []));
  const found = await lookupProducts(orgId, ids);
  const pathOf = categories ? await categoryTree(orgId) : () => [];
  const info = new Map<string, ProductInfo>();

  for (const [id, product] of found) {
    info.set(id, {
      code: product.code,
      barcode: product.barcode,
      unit: product.unit,
      categoryPath: pathOf(product.categoryId),
    });
  }

  return info;
};

const fieldsOf = (built: BuiltReceipt) => ({ ...built.totals, request: built.request });

const update = (tx: Tx, id: string, fields: Partial<Receipt>) =>
  tx
    .update(ebarimtReceipts)
    .set({ ...fields, updatedAt: new Date() })
    .where(eq(ebarimtReceipts.id, id))
    .returning();

/** Sends the receipt and stores the answer; a replaced receipt stops counting. */
const send = async (
  orgId: string,
  request: IssueRequest,
  config: ReceiptConfig,
  receipt: { id: string; previous: Receipt | null; sent: BuiltReceipt; buyer: Buyer },
) => {
  const result = await putReceipt(config.posApiUrl, receipt.sent.request);

  return withOrg(orgId, async (tx) => {
    if (!result.ok) {
      logger.warn({ orgId, receiptId: receipt.id, error: result.error }, 'eBarimt receipt failed');

      return update(tx, receipt.id, {
        ...receipt.buyer,
        ...fieldsOf(receipt.sent),
        status: 'failed',
        error: result.error,
        response: result.response,
      });
    }

    const { ok: _ok, response, ...bill } = result;

    const rows = await update(tx, receipt.id, {
      ...receipt.buyer,
      ...fieldsOf(receipt.sent),
      ...bill,
      status: 'success',
      response,
      replacesId: receipt.previous?.id ?? null,
    });

    if (receipt.previous) {
      await update(tx, receipt.previous.id, { inactiveAt: new Date() });
    }

    await publishEvent(tx, {
      type: EVENTS.ebarimtIssued,
      payload: {
        receiptId: receipt.id,
        contentType: request.contentType,
        contentId: request.contentId,
        billId: bill.billId,
        totalAmount: receipt.sent.totals.totalAmount,
        sendEmail: config.sendEmail,
      },
      ...subjectOf(request.content),
      summary: `eBarimt receipt ${bill.billId ?? ''} issued`,
      entityType: TIMELINE_OF[request.contentType],
      entityId: request.contentId,
      ...(request.userId && { actorUserId: request.userId }),
    });

    return rows;
  });
};

type Prepared = NonNullable<Awaited<ReturnType<typeof prepare>>>;

/** Who it is for and what it holds; throws when it can't be built. */
const build = async (orgId: string, request: IssueRequest, prepared: Prepared) => {
  if (request.currency !== 'MNT') throw new Error('eBarimt takes receipts in MNT only');

  const { config, rules } = prepared;

  const products = await productsOf(
    orgId,
    request.content.lines,
    rules.some((rule) => rule.categoryIds.length || rule.excludeCategoryIds.length),
  );

  const buyer = await findBuyer(orgId, config, request.content);

  const built = buildReceipts({
    ...prepared,
    content: request.content,
    products,
    buyer,
    stageId: request.stageId,
    inactiveId: prepared.previous?.billId ?? null,
  });

  return { ...built, buyer };
};

/** Lines kept off PosAPI (NOT_SEND) next to sent ones: an unsent receipt of their own. */
const keepUnsent = (orgId: string, request: IssueRequest, unsent: BuiltReceipt, buyer: Buyer) =>
  withOrg(orgId, (tx) =>
    tx
      .insert(ebarimtReceipts)
      .values({
        ...buyer,
        ...fieldsOf(unsent),
        orgId,
        key: `${request.key}:unsent`,
        kind: 'put',
        contentType: request.contentType,
        contentId: request.contentId,
        stageId: request.stageId,
        number: request.content.number,
        createdBy: request.userId,
        status: 'unsent',
      })
      .onConflictDoNothing(),
  );

/**
 * Issues the sale's receipt through PosAPI, once per `key`. Call it after the
 * sale has committed, never inside a transaction. A problem with the receipt
 * never throws: it is stored on the receipt and logged, and the receipt can be
 * sent again. Returns the receipt, or null when eBarimt is off or the key is taken.
 */
export const issueReceipt = async (orgId: string, request: IssueRequest) => {
  const prepared = await prepare(orgId, request);

  if (!prepared) return null;

  const { config, claimed, previous } = prepared;

  try {
    const { sent, unsent, buyer } = await build(orgId, request, prepared);

    if (sent && unsent) await keepUnsent(orgId, request, unsent, buyer);

    const receipt = sent ?? unsent;

    if (!receipt) throw new Error('The sale has no lines to put on a receipt');

    const [row] =
      config.skip || !sent
        ? await withOrg(orgId, (tx) =>
            update(tx, claimed.id, { ...buyer, ...fieldsOf(receipt), status: 'unsent' }),
          )
        : await send(orgId, request, config, { id: claimed.id, previous, sent, buyer });

    return row ?? null;
  } catch (error) {
    logger.warn({ err: error, orgId, receiptId: claimed.id }, 'eBarimt receipt failed');

    const [row] = await withOrg(orgId, (tx) =>
      update(tx, claimed.id, { status: 'failed', error: describe(error) }),
    );

    return row ?? null;
  }
};
