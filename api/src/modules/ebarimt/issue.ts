import { ORPCError } from '@orpc/server';
import { and, asc, desc, eq, isNotNull, isNull, ne } from 'drizzle-orm';
import { EVENTS, TIMELINE_OF } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { publishEvent, subjectOf } from '#/db/core-functions.ts';
import { ebarimtProductGroups, ebarimtProductRules, ebarimtReceipts } from '#/db/schema/ebarimt.ts';
import { categoryTree, lookupProducts } from '#/modules/deals/catalog.ts';
import { logger } from '#/logger.ts';
import {
  type BuiltReceipt,
  type Buyer,
  buildReceipts,
  type ProductInfo,
  type ReceiptContent,
} from './build.ts';
import { findBuyer } from './buyer.ts';
import { ebarimtConfigsOf, pickEbarimt } from '#/modules/payments/payments.service.ts';
import {
  behaviourOf,
  noTaxpayer,
  type ReceiptConfig,
  receiptConfig,
  stageAction,
} from './config.ts';
import { type Sale, saleOf } from './content.ts';
import { putReceipt } from './posapi.ts';
import { queueRecord, recordQuietly } from './register.ts';

export type Receipt = typeof ebarimtReceipts.$inferSelect;

/** What one attempt left: the receipt, and whether another try may go better. */
export interface Outcome {
  receipt: Receipt | null;
  /** PosAPI or core was not reached. */
  retryable: boolean;
}

const describe = (error: unknown) =>
  error instanceof Error ? error.message : 'The receipt could not be built';

/** Core did not answer: the catalog or a company lookup can be tried again. */
const unreachable = (error: unknown) =>
  error instanceof ORPCError && error.code === 'SERVICE_UNAVAILABLE';

export const update = async (tx: Tx, id: string, fields: Partial<Receipt>) => {
  const [row] = await tx
    .update(ebarimtReceipts)
    .set({ ...fields, updatedAt: new Date() })
    .where(eq(ebarimtReceipts.id, id))
    .returning();

  return row ?? null;
};

/** Stores why the receipt failed. */
const fail = async (orgId: string, id: string, error: string, retryable: boolean) => ({
  receipt: await withOrg(orgId, (tx) => update(tx, id, { status: 'failed', error })),
  retryable,
});

/** Active: issued, and not returned or replaced since. */
const activeReceipts = (receipt: Receipt) =>
  and(
    eq(ebarimtReceipts.contentType, receipt.contentType),
    eq(ebarimtReceipts.contentId, receipt.contentId),
    eq(ebarimtReceipts.kind, 'put'),
    eq(ebarimtReceipts.status, 'success'),
    isNotNull(ebarimtReceipts.billId),
    isNull(ebarimtReceipts.inactiveAt),
    ne(ebarimtReceipts.id, receipt.id),
  );

/**
 * Sales' side of the receipt: its settings and its stage's changes, the rules and groups, and
 * the receipt it replaces; null when its stage no longer issues receipts.
 */
const prepare = (orgId: string, receipt: Receipt) =>
  withOrg(orgId, async (tx) => {
    const action = receipt.stageId ? await stageAction(tx, receipt.stageId) : null;

    if (receipt.stageId && action?.kind !== 'put') return null;

    const [previous] = await tx
      .select()
      .from(ebarimtReceipts)
      .where(activeReceipts(receipt))
      .orderBy(desc(ebarimtReceipts.createdAt))
      .limit(1);

    return {
      behaviour: await behaviourOf(tx),
      overrides: action?.overrides ?? {},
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

type Prepared = NonNullable<Awaited<ReturnType<typeof prepare>>> & { config: ReceiptConfig };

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

/** Who it is for and what it holds; throws when it can't be built. */
const build = async (orgId: string, receipt: Receipt, sale: Sale, prepared: Prepared) => {
  if (sale.currency !== 'MNT') throw new Error('eBarimt takes receipts in MNT only');

  const { config, rules } = prepared;

  const products = await productsOf(
    orgId,
    sale.content.lines,
    rules.some((rule) => rule.categoryIds.length || rule.excludeCategoryIds.length),
  );

  const buyer = await findBuyer(orgId, config, sale.content);

  const built = buildReceipts({
    ...prepared,
    content: sale.content,
    products,
    buyer,
    stageId: receipt.stageId,
    inactiveId: prepared.previous?.billId ?? null,
  });

  return { ...built, buyer };
};

/** Sends the receipt and stores the answer; a replaced receipt stops counting. */
const send = async (
  orgId: string,
  receipt: Receipt,
  sale: Sale,
  config: ReceiptConfig,
  built: { previous: Receipt | null; sent: BuiltReceipt; buyer: Buyer },
): Promise<Outcome> => {
  const result = await putReceipt(config.posApiUrl, built.sent.request);
  const fields = { ...built.buyer, ...fieldsOf(built.sent), ebarimtId: config.ebarimtId };

  if (!result.ok) {
    logger.warn({ orgId, receiptId: receipt.id, error: result.error }, 'eBarimt receipt failed');

    return {
      receipt: await withOrg(orgId, (tx) =>
        update(tx, receipt.id, {
          ...fields,
          status: 'failed',
          error: result.error,
          response: result.response,
        }),
      ),
      // No answer at all: PosAPI was not reached.
      retryable: result.response === null,
    };
  }

  const { ok: _ok, response, ...bill } = result;

  const row = await withOrg(orgId, async (tx) => {
    const issued = await update(tx, receipt.id, {
      ...fields,
      ...bill,
      status: 'success',
      response,
      replacesId: built.previous?.id ?? null,
    });

    if (built.previous) await update(tx, built.previous.id, { inactiveAt: new Date() });

    await queueRecord(tx, orgId, receipt.id);

    await publishEvent(tx, {
      type: EVENTS.ebarimtIssued,
      payload: {
        receiptId: receipt.id,
        contentType: receipt.contentType,
        contentId: receipt.contentId,
        billId: bill.billId,
        totalAmount: built.sent.totals.totalAmount,
        sendEmail: config.sendEmail,
      },
      ...subjectOf(sale.content),
      summary: `eBarimt receipt ${bill.billId ?? ''} issued`,
      entityType: TIMELINE_OF[receipt.contentType],
      entityId: receipt.contentId,
      ...(receipt.createdBy && { actorUserId: receipt.createdBy }),
    });

    return issued;
  });

  await recordQuietly(orgId, [receipt.id]);

  return { receipt: row, retryable: false };
};

/** Lines kept off PosAPI (NOT_SEND) next to sent ones: an unsent receipt of their own. */
const keepUnsent = (
  orgId: string,
  receipt: Receipt,
  unsent: BuiltReceipt,
  { buyer, config }: { buyer: Buyer; config: ReceiptConfig },
) =>
  withOrg(orgId, (tx) =>
    tx
      .insert(ebarimtReceipts)
      .values({
        ...buyer,
        ...fieldsOf(unsent),
        ebarimtId: config.ebarimtId,
        orgId,
        key: `${receipt.key}:unsent`,
        kind: 'put',
        contentType: receipt.contentType,
        contentId: receipt.contentId,
        stageId: receipt.stageId,
        number: receipt.number,
        createdBy: receipt.createdBy,
        status: 'unsent',
      })
      .onConflictDoNothing(),
  );

/**
 * Builds a claimed receipt from its sale as it is now and issues it through PosAPI. Call it
 * outside a transaction. A problem never throws: it is stored on the receipt and logged.
 */
export const issueReceipt = async (orgId: string, receipt: Receipt): Promise<Outcome> => {
  try {
    const [sale, local, configs] = await Promise.all([
      saleOf(orgId, receipt),
      prepare(orgId, receipt),
      ebarimtConfigsOf(orgId),
    ]);

    if (!sale) {
      const why =
        receipt.contentType === 'deal' ? 'The sale is gone' : 'The POS till sends its own receipts';

      return await fail(orgId, receipt.id, why, false);
    }

    if (!local) return await fail(orgId, receipt.id, 'eBarimt is off for this sale', false);

    // The stage's own config, else its POS's or pipeline's, else the organisation's default.
    const taxpayer = pickEbarimt(configs, local.overrides.ebarimtId, sale.ebarimtId);

    if (taxpayer?.status !== 'active') {
      return await fail(orgId, receipt.id, noTaxpayer(taxpayer), false);
    }

    const prepared = {
      ...local,
      config: receiptConfig(taxpayer, local.behaviour, local.overrides),
    };

    const { sent, unsent, buyer } = await build(orgId, receipt, sale, prepared);
    const { config } = prepared;

    if (sent && unsent) await keepUnsent(orgId, receipt, unsent, { buyer, config });

    const built = sent ?? unsent;

    if (!built) throw new Error('The sale has no lines to put on a receipt');

    if (config.skip || !sent) {
      return {
        receipt: await withOrg(orgId, (tx) =>
          update(tx, receipt.id, {
            ...buyer,
            ...fieldsOf(built),
            ebarimtId: config.ebarimtId,
            status: 'unsent',
          }),
        ),
        retryable: false,
      };
    }

    return await send(orgId, receipt, sale, config, {
      previous: prepared.previous,
      sent,
      buyer,
    });
  } catch (error) {
    logger.warn({ err: error, orgId, receiptId: receipt.id }, 'eBarimt receipt failed');

    return fail(orgId, receipt.id, describe(error), unreachable(error));
  }
};
