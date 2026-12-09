import type { EbarimtLineTaxInfo } from '@erxes/core-contract';
import { and, asc, eq } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { pipelines, stages } from '#/db/schema/pipelines.ts';
import { inDealCurrency } from '#/modules/deals/lines.service.ts';
import { pos, posOrderLines, posOrders } from '#/db/schema/pos.ts';
import { paymentsOf, taxDeal } from '#/modules/ebarimt/content.ts';
import { ebarimtConfigsOf, pickEbarimt } from '#/modules/payments/payments.service.ts';
import { posConfigOf, stageConfigOf } from './config.ts';
import type { Credentials } from './erkhet-api.ts';
import { buyerOf, emailsOf, otherCode, productCodes, teamCodes } from './lookups.ts';
import {
  dateOf,
  erkhetDate,
  type Line,
  moveOrder,
  posReturnOrder,
  returnOrder,
  saleOrder,
  taxRuleOf,
} from './payloads.ts';

// Builds what a sync log sends from the deal or POS order as it is now, so a
// retry after a fix sends the fixed document.

/** Erkhet's actions. */
export const ACTIONS = {
  sale: 'get-response-send-order-info',
  move: 'get-response-inv-movement-info',
  return: 'get-response-return-order',
  checkSynced: 'check-order-synced',
  product: 'product-change',
  customer: 'customer-change',
} as const;

/** What goes to Erkhet, without the credentials; nested values go as JSON. */
export type Request = Record<string, unknown>;

export interface Document {
  action: string;
  request: Request;
  credentials: Credentials;
  /** A deal property that gets Erkhet's refusal. */
  responseField: string | null;
}

/** A document that can't be built: the reason is stored on the log. */
export class NotSendable extends Error {}

const assertMnt = (currency: string) => {
  if (currency !== 'MNT') throw new NotSendable('Erkhet takes documents in MNT only');
};

/** Lines Erkhet knows: with a product that has a code. */
const linesOf = <T extends { productId: string | null }>(rows: T[], codes: Map<string, string>) =>
  rows.flatMap((row) => {
    const code = row.productId ? codes.get(row.productId) : undefined;

    return code ? [{ row, code }] : [];
  });

const loadDeal = (orgId: string, dealId: string, stageId: string) =>
  withOrg(orgId, async (tx) => {
    const [found] = await tx
      .select({ deal: deals, ebarimtId: pipelines.ebarimtId })
      .from(deals)
      .innerJoin(stages, eq(stages.id, deals.stageId))
      .innerJoin(pipelines, eq(pipelines.id, stages.pipelineId))
      .where(eq(deals.id, dealId));

    const config = await stageConfigOf(tx, stageId);

    if (!found) throw new NotSendable('The deal is gone');

    const { deal } = found;

    if (!config) throw new NotSendable('The stage no longer sends deals to Erkhet');

    const lines = await tx
      .select()
      .from(dealLines)
      .where(and(inDealCurrency(dealId, deal.currency), eq(dealLines.used, true)))
      .orderBy(asc(dealLines.order), asc(dealLines.createdAt));

    const ruleTeams = config.stage.moveRules.flatMap((rule) => [rule.branchId, rule.departmentId]);
    const lineTeams = lines.flatMap((line) => [line.branchId, line.departmentId]);

    return {
      deal,
      /** The pipeline's eBarimt config; null: the organisation's default. */
      ebarimtId: found.ebarimtId,
      config,
      lines,
      codes: await teamCodes(tx, [...ruleTeams, ...lineTeams]),
    };
  });

type LoadedDeal = Awaited<ReturnType<typeof loadDeal>>;

type LineTaxes = Map<string, EbarimtLineTaxInfo | null>;

const untaxed = (): LineTaxes => new Map();

/**
 * The deal sold now: its lines taxed by core's eBarimt and kept on the deal, with the config its
 * last receipt used, else its pipeline's. None while the organisation has no eBarimt.
 */
const saleTaxes = async (
  orgId: string,
  { deal, ebarimtId, lines }: LoadedDeal,
): Promise<LineTaxes> => {
  const config = pickEbarimt(await ebarimtConfigsOf(orgId), deal.taxInfo?.ebarimtId, ebarimtId);

  if (!config) return untaxed();

  const tax = await taxDeal(orgId, deal.id, config.id, lines);

  return new Map(lines.map((line, index) => [line.id, tax.lines[index] ?? null]));
};

/** The deal's used lines Erkhet knows, with their taxes (a sale's), units and sellers. */
const soldLines = async (orgId: string, loaded: LoadedDeal, taxes: LineTaxes) => {
  const { deal, lines, codes } = loaded;

  const products = await productCodes(
    orgId,
    lines.flatMap((line) => (line.productId ? [line.productId] : [])),
  );

  const emails = await emailsOf(orgId, [
    deal.assignedUserIds[0] ?? null,
    ...lines.map((line) => line.assignedUserId),
  ]);

  const sold: Line[] = linesOf(lines, products).map(({ row, code }) => ({
    productCode: code,
    quantity: row.quantity,
    amount: row.amount,
    discount: row.discount,
    otherCode: otherCode(codes, row),
    workerEmail: row.assignedUserId ? (emails.get(row.assignedUserId) ?? null) : null,
    taxRule: taxRuleOf(taxes.get(row.id) ?? null),
  }));

  return { sold, dealEmail: emails.get(deal.assignedUserIds[0] ?? '') ?? null };
};

/** The deal's document for the stage that sends it. */
export const dealDocument = async (
  orgId: string,
  dealId: string,
  stageId: string,
  now = new Date(),
): Promise<Document> => {
  const loaded = await loadDeal(orgId, dealId, stageId);
  const { deal, config, codes } = loaded;
  const { stage } = config;
  const base = { credentials: config.credentials, responseField: stage.responseField };

  if (stage.kind === 'return') {
    return {
      ...base,
      action: ACTIONS.return,
      request: {
        userEmail: config.userEmail,
        orderInfos: [returnOrder(deal.id, stage.returnKind, config.pay.defaultPay, now)],
      },
    };
  }

  assertMnt(deal.currency);

  // Only a sale carries taxes; a move moves stock.
  const taxes = stage.kind === 'sale' ? await saleTaxes(orgId, loaded) : untaxed();
  const { sold, dealEmail } = await soldLines(orgId, loaded, taxes);
  const buyer = await buyerOf(orgId, deal);

  const common = {
    orderId: deal.id,
    number: deal.number ?? '',
    description: deal.name,
    date: dateOf(stage.dateKind, deal, now),
    customerCode: buyer.customerCode,
    lines: sold,
  };

  if (stage.kind === 'move') {
    const moveRules = stage.moveRules.map((rule) => ({
      branchCode: codes.get(rule.branchId ?? '') ?? '',
      departmentCode: codes.get(rule.departmentId ?? '') ?? '',
      account: rule.account,
      location: rule.location,
      moveAccount: rule.moveAccount,
      moveLocation: rule.moveLocation,
    }));

    return {
      ...base,
      action: ACTIONS.move,
      request: {
        userEmail: config.userEmail,
        ...moveOrder(common, moveRules, config.defaultCustomer),
      },
    };
  }

  const sale = {
    ...common,
    billType: buyer.billType,
    workerEmail: dealEmail,
    hasVat: config.hasVat,
    hasCityTax: config.hasCityTax,
    payments: deal.payments,
  };

  return {
    ...base,
    action: ACTIONS.sale,
    request: { userEmail: config.userEmail, orderInfos: [saleOrder(sale, config.pay)] },
  };
};

const loadOrder = (orgId: string, orderId: string) =>
  withOrg(orgId, async (tx) => {
    const [order] = await tx.select().from(posOrders).where(eq(posOrders.id, orderId));

    if (!order) throw new NotSendable('The POS order is gone');

    const config = await posConfigOf(tx, order.posId);

    if (!config) throw new NotSendable('The POS no longer sends orders to Erkhet');

    const [till] = await tx.select({ name: pos.name }).from(pos).where(eq(pos.id, order.posId));

    const lines = await tx
      .select()
      .from(posOrderLines)
      .where(eq(posOrderLines.orderId, orderId))
      .orderBy(asc(posOrderLines.order));

    return { order, config, lines, posName: till?.name ?? '' };
  });

/** The POS order's sale, or its return once returned. */
export const posOrderDocument = async (orgId: string, orderId: string): Promise<Document> => {
  const { order, config, lines, posName } = await loadOrder(orgId, orderId);
  const base = { credentials: config.credentials, responseField: null };

  if (order.status === 'return') {
    return {
      ...base,
      action: ACTIONS.return,
      request: {
        userEmail: config.userEmail,
        orderInfos: [posReturnOrder(order.id, order.paidAt)],
      },
    };
  }

  assertMnt(order.currency);

  const products = await productCodes(
    orgId,
    lines.map((line) => line.productId),
  );

  const buyer = await buyerOf(orgId, {
    customerId: order.buyerType === 'customer' ? order.buyerId : null,
    companyId: order.buyerType === 'company' ? order.buyerId : null,
    regNo: order.billTo?.type === 'company' ? order.billTo.regNo : null,
  });

  const workerEmail = (await emailsOf(orgId, [order.userId])).get(order.userId ?? '') ?? null;

  const sale = {
    orderId: order.id,
    number: order.number,
    description: posName,
    date: { date: erkhetDate(order.paidAt ?? order.createdAt), checkDate: false },
    billType: buyer.billType,
    customerCode: buyer.customerCode,
    workerEmail,
    hasVat: config.hasVat,
    hasCityTax: config.hasCityTax,
    payments: paymentsOf(order),
    // As the till taxed it when it was paid.
    lines: linesOf(lines, products).map(({ row, code }) => ({
      productCode: code,
      quantity: row.quantity,
      amount: row.amount,
      discount: row.discount,
      otherCode: '',
      workerEmail,
      taxRule: taxRuleOf(row.taxInfo),
    })),
  };

  return {
    ...base,
    action: ACTIONS.sale,
    request: { userEmail: config.userEmail, orderInfos: [saleOrder(sale, config.pay)] },
  };
};
