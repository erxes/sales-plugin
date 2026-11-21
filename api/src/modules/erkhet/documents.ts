import { and, asc, eq } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { inDealCurrency } from '#/modules/deals/lines.service.ts';
import { pos, posOrderLines, posOrders } from '#/db/schema/pos.ts';
import { paymentsOf } from '#/modules/ebarimt/content.ts';
import { posConfigOf, stageConfigOf } from './config.ts';
import type { Credentials } from './erkhet-api.ts';
import { buyerOf, emailsOf, otherCode, productsFor, rulesOf, teamCodes } from './lookups.ts';
import {
  dateOf,
  erkhetDate,
  type Line,
  moveOrder,
  posReturnOrder,
  returnOrder,
  saleOrder,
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

type Products = Awaited<ReturnType<typeof productsFor>>;

/** Lines Erkhet knows: with a product that has a code. */
const linesOf = <T extends { productId: string | null }>(rows: T[], products: Products) =>
  rows.flatMap((row) => {
    const product = row.productId ? products.get(row.productId) : undefined;

    return product?.code ? [{ row, product }] : [];
  });

const loadDeal = (orgId: string, dealId: string, stageId: string) =>
  withOrg(orgId, async (tx) => {
    const [deal] = await tx.select().from(deals).where(eq(deals.id, dealId));
    const config = await stageConfigOf(tx, stageId);

    if (!deal) throw new NotSendable('The deal is gone');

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
      config,
      lines,
      rules: await rulesOf(tx, config.ruleIds),
      codes: await teamCodes(tx, [...ruleTeams, ...lineTeams]),
    };
  });

type LoadedDeal = Awaited<ReturnType<typeof loadDeal>>;

/** The deal's used lines Erkhet knows, with their taxes, units and sellers. */
const soldLines = async (orgId: string, stageId: string, loaded: LoadedDeal) => {
  const { deal, lines, rules, codes } = loaded;

  const products = await productsFor(
    orgId,
    lines.flatMap((line) => (line.productId ? [line.productId] : [])),
    rules,
    stageId,
  );

  const emails = await emailsOf(orgId, [
    deal.assignedUserIds[0] ?? null,
    ...lines.map((line) => line.assignedUserId),
  ]);

  const sold: Line[] = linesOf(lines, products).map(({ row, product }) => ({
    productCode: product.code,
    quantity: row.quantity,
    amount: row.amount,
    discount: row.discount,
    otherCode: otherCode(codes, row),
    workerEmail: row.assignedUserId ? (emails.get(row.assignedUserId) ?? null) : null,
    taxRule: product.taxRule,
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

  const { sold, dealEmail } = await soldLines(orgId, stageId, loaded);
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

    return {
      order,
      config,
      lines,
      posName: till?.name ?? '',
      rules: await rulesOf(tx, config.ruleIds),
    };
  });

/** The POS order's sale, or its return once returned. */
export const posOrderDocument = async (orgId: string, orderId: string): Promise<Document> => {
  const { order, config, lines, posName, rules } = await loadOrder(orgId, orderId);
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

  const products = await productsFor(
    orgId,
    lines.map((line) => line.productId),
    rules,
    null,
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
    lines: linesOf(lines, products).map(({ row, product }) => ({
      productCode: product.code,
      quantity: row.quantity,
      amount: row.amount,
      discount: row.discount,
      otherCode: '',
      workerEmail,
      taxRule: product.taxRule,
    })),
  };

  return {
    ...base,
    action: ACTIONS.sale,
    request: { userEmail: config.userEmail, orderInfos: [saleOrder(sale, config.pay)] },
  };
};
