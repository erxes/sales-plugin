import { type EbarimtTaxInfo, taxOfLine } from '@erxes/core-contract';
import type { TAX_TYPES } from '#/db/schema/ebarimt.ts';
import type { ReceiptConfig } from './config.ts';
import { combineGroups, type SaleLine } from './lines.ts';
import type { ReceiptGroup } from './tax.ts';

// Builds the PosAPI 3.0 receipt. The plugin keeps money in the smallest unit;
// PosAPI takes tögrög with two decimals, so amounts are divided by 100 only here.

const toTugrik = (minor: number) => Math.round(minor) / 100;

const isValidBarcode = (barcode: string) => {
  if (![8, 12, 13, 14, 18].includes(barcode.length) || !/^\d+$/.test(barcode)) return false;

  const digits = barcode.slice(0, -1).split('').toReversed().map(Number);
  const total = digits.reduce((sum, digit, index) => sum + digit * (index % 2 === 0 ? 3 : 1), 0);

  return (10 - (total % 10)) % 10 === Number(barcode.slice(-1));
};

/** Who the receipt is for. */
export interface Buyer {
  type: 'B2C_RECEIPT' | 'B2B_RECEIPT';
  customerTin: string | null;
  customerName: string | null;
  consumerNo: string | null;
}

/** A sale, whatever it came from: a deal, a POS order. */
export interface ReceiptContent {
  number: string | null;
  date: Date;
  /** Each with its exception to the sale's `taxInfo`. */
  lines: SaleLine[];
  /** Amount paid by payment type, in the smallest unit. */
  payments: Record<string, number>;
  /** Payment types whose share gets no receipt (`skipEbarimt`). */
  unreceipted: string[];
}

/** What the builder reads about core's products. */
export interface ProductInfo {
  code: string | null;
  barcode: string | null;
  unit: string | null;
}

/** What the builder reads of the settings: the merchant and the payment codes. */
export type BuildConfig = Pick<
  ReceiptConfig,
  | 'merchantTin'
  | 'districtCode'
  | 'branchNo'
  | 'posNo'
  | 'classificationCode'
  | 'paymentCodes'
  | 'preTaxPaymentTypes'
>;

export interface BuildInput {
  content: ReceiptContent;
  config: BuildConfig;
  /** How eBarimt taxes the sale: its config's VAT and city tax (`ebarimt.taxInfo`). */
  taxInfo: EbarimtTaxInfo;
  /** Core's active product groups, in the order they apply. */
  groups: ReceiptGroup[];
  products: Map<string, ProductInfo>;
  buyer: Buyer;
  /** The bill this receipt replaces. */
  inactiveId: string | null;
  today?: Date;
}

interface Item {
  taxType: (typeof TAX_TYPES)[number];
  taxCode: string | null;
  line: SaleLine;
  product: ProductInfo | null;
  vat: number;
  cityTax: number;
}

/** Payment types the receipt leaves out: an earlier receipt covered them, or they take none. */
const notReceipted = (content: ReceiptContent, config: BuildConfig) =>
  new Set([...config.preTaxPaymentTypes, ...content.unreceipted]);

/**
 * The share of payment types the receipt leaves out comes off every line. The share is of what
 * the sale comes to, or of what was paid when that is more: what is not paid yet is cash.
 */
const withoutPrepaid = (lines: SaleLine[], content: ReceiptContent, config: BuildConfig) => {
  const paid = Object.values(content.payments).reduce((sum, amount) => sum + amount, 0);
  const total = lines.reduce((sum, line) => sum + line.amount, 0);
  const left = notReceipted(content, config);

  const prepaid = [...left].reduce((sum, type) => sum + (content.payments[type] ?? 0), 0);
  const base = Math.max(paid, total);

  const ratio = prepaid && base ? Math.min(1, prepaid / base) : 0;

  return lines.map((line) => {
    const cut = Math.round(line.amount * ratio);

    return { ...line, amount: line.amount - cut, discount: line.discount + cut };
  });
};

const itemsOf = (input: BuildInput): Item[] => {
  const grouped = combineGroups(
    input.content.lines.filter((line) => line.quantity > 0),
    input.groups,
  );

  return withoutPrepaid(grouped, input.content, input.config).map((line) => {
    // The function core's receipts tax lines by, so this receipt and core's can't differ.
    const { vatPercent, ctaxPercent } = taxOfLine(input.taxInfo, line.taxInfo);
    const percent = 100 + vatPercent + ctaxPercent;

    return {
      taxType: line.taxInfo?.taxType ?? 'VAT_ABLE',
      taxCode: line.taxInfo?.taxCode ?? null,
      line,
      product: (line.productId && input.products.get(line.productId)) || null,
      vat: Math.round((line.amount * vatPercent) / percent),
      cityTax: Math.round((line.amount * ctaxPercent) / percent),
    };
  });
};

const posItem = ({ line, product, taxCode, vat, cityTax }: Item, config: BuildConfig) => {
  const barcode = product?.barcode ?? '';

  return {
    name: product?.code ? `${product.code} - ${line.name}` : line.name,
    barCode: barcode,
    barCodeType: isValidBarcode(barcode) ? 'GS1' : 'UNDEFINED',
    classificationCode: config.classificationCode,
    ...(taxCode && { taxProductCode: taxCode }),
    measureUnit: product?.unit || 'ш',
    qty: line.quantity,
    unitPrice: toTugrik(line.unitPrice),
    totalBonus: toTugrik(line.discount),
    totalVAT: toTugrik(vat),
    totalCityTax: toTugrik(cityTax),
    totalAmount: toTugrik(line.amount),
    data: {},
  };
};

const sum = (items: Item[], pick: (item: Item) => number) =>
  items.reduce((total, item) => total + pick(item), 0);

/** Card and other payments by their PosAPI code; the rest of the total is cash. */
const paymentsOf = (total: number, content: ReceiptContent, config: BuildConfig) => {
  const byCode = new Map<string, number>();
  const leftOut = notReceipted(content, config);
  let left = total;

  for (const [type, amount] of Object.entries(content.payments)) {
    if (type === 'cash' || leftOut.has(type)) continue;

    const code = config.paymentCodes[type] ?? (/card/i.test(type) ? 'PAYMENT_CARD' : 'CASH');
    const paid = Math.min(amount, left);

    if (paid <= 0) continue;

    byCode.set(code, (byCode.get(code) ?? 0) + paid);
    left -= paid;
  }

  if (left > 0) byCode.set('CASH', (byCode.get('CASH') ?? 0) + left);

  return [...byCode].map(([code, paid]) => ({
    code,
    exchangeCode: '',
    status: 'PAID',
    paidAmount: toTugrik(paid),
  }));
};

/** The totals in the smallest unit, and the receipt as PosAPI takes it. */
const receiptOf = (items: Item[], input: BuildInput, payments: boolean) => {
  const { config, content, buyer } = input;

  const totals = {
    totalAmount: sum(items, (item) => item.line.amount),
    totalVat: sum(items, (item) => item.vat),
    totalCityTax: sum(items, (item) => item.cityTax),
  };

  const today = input.today ?? new Date();

  const earlier =
    content.date.getMonth() !== today.getMonth() ||
    content.date.getFullYear() !== today.getFullYear();

  const byType = Map.groupBy(items, (item) => item.taxType);

  return {
    totals,
    request: {
      totalAmount: toTugrik(totals.totalAmount),
      totalVAT: toTugrik(totals.totalVat),
      totalCityTax: toTugrik(totals.totalCityTax),
      districtCode: config.districtCode,
      branchNo: config.branchNo,
      merchantTin: config.merchantTin,
      posNo: config.posNo,
      type: buyer.type,
      ...(buyer.customerTin && { customerTin: buyer.customerTin }),
      ...(buyer.consumerNo && { consumerNo: buyer.consumerNo }),
      ...(earlier && { reportMonth: content.date.toISOString().slice(0, 10) }),
      ...(input.inactiveId && { inactiveId: input.inactiveId }),
      data: {},
      receipts: [...byType].map(([taxType, group]) => ({
        merchantTin: config.merchantTin,
        totalAmount: toTugrik(sum(group, (item) => item.line.amount)),
        totalVAT: toTugrik(sum(group, (item) => item.vat)),
        totalCityTax: toTugrik(sum(group, (item) => item.cityTax)),
        taxType,
        data: {},
        items: group.map((item) => posItem(item, config)),
      })),
      payments: paymentsOf(
        totals.totalAmount,
        payments ? content : { ...content, payments: {} },
        config,
      ),
    },
  };
};

export type BuiltReceipt = ReturnType<typeof receiptOf>;

/**
 * The receipt PosAPI gets, and the lines kept off it (NOT_SEND), which the
 * plugin keeps as an unsent receipt. Either is null when it has no lines.
 */
export const buildReceipts = (input: BuildInput) => {
  const items = itemsOf(input);
  const sent = items.filter((item) => item.taxType !== 'NOT_SEND');
  const kept = items.filter((item) => item.taxType === 'NOT_SEND');

  return {
    sent: sent.length ? receiptOf(sent, input, true) : null,
    unsent: kept.length ? receiptOf(kept, { ...input, inactiveId: null }, false) : null,
  };
};
