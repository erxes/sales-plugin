import type { EbarimtLineTaxInfo } from '@erxes/core-contract';
import type {
  ERKHET_DATE_KINDS,
  ERKHET_PAY_FIELDS,
  ERKHET_RETURN_KINDS,
} from '#/db/schema/erkhet.ts';

// Erkhet's documents, built from what sales holds. Sales keeps money in the
// smallest unit; Erkhet takes tögrög, so amounts are divided by 100 only here.

type PayField = (typeof ERKHET_PAY_FIELDS)[number];

const toTugrik = (minor: number) => Math.round(minor) / 100;

/** Erkhet's taxes for a line: how eBarimt taxes it otherwise than its sale. */
export interface TaxRule {
  taxType?: string;
  taxCode?: string | null;
  citytaxPercent?: number;
}

/** The line's exception to its sale's eBarimt `taxInfo`, as Erkhet takes it; none: `{}`. */
export const taxRuleOf = (line: EbarimtLineTaxInfo | null): TaxRule => ({
  ...(line?.taxType && { taxType: line.taxType, taxCode: line.taxCode }),
  ...(typeof line?.ctaxPercent === 'number' && { citytaxPercent: line.ctaxPercent }),
});

/** A sold line, amounts in the smallest unit; `amount` is what the buyer pays for it. */
export interface Line {
  productCode: string;
  quantity: number;
  amount: number;
  discount: number;
  /** Erkhet's `<branch code>_<department code>`, when the line names either. */
  otherCode: string;
  workerEmail: string | null;
  taxRule: TaxRule;
}

/** How the stage or POS splits what was paid across Erkhet's payment fields. */
export interface PayConfig {
  defaultPay: PayField;
  payFields: Record<string, PayField>;
  /** Payment types an earlier receipt already covered: their share comes off the lines. */
  preTaxTypes: string[];
}

/** Erkhet's field for a sales payment type when the stage names none. */
const DEFAULT_FIELDS: Record<string, PayField> = {
  cash: 'cashAmount',
  bank: 'mobileAmount',
  mobile: 'mobileAmount',
  pos: 'cardAmount',
  card: 'cardAmount',
  prepay: 'preAmount',
  barter: 'debtBarterAmount',
};

const fieldOf = (config: PayConfig, type: string) =>
  config.payFields[type] ?? DEFAULT_FIELDS[type] ?? config.defaultPay;

/**
 * The prepaid share of the sale: payments of the pre-tax types over all paid,
 * as a fraction (0 when none), which comes off each line.
 */
const prepaidShare = (payments: Record<string, number>, config: PayConfig) => {
  const total = Object.values(payments).reduce((sum, amount) => sum + amount, 0);
  const prepaid = config.preTaxTypes.reduce((sum, type) => sum + (payments[type] ?? 0), 0);

  return prepaid > 0 && total > 0 && prepaid <= total ? prepaid / total : 0;
};

/**
 * The payments by Erkhet field, in the smallest unit. What was not paid goes
 * to the default field; an overpayment comes off it first, then off the others.
 */
const splitPayments = (total: number, payments: Record<string, number>, config: PayConfig) => {
  const fields = new Map<PayField, number>();

  const add = (field: PayField, amount: number) =>
    fields.set(field, (fields.get(field) ?? 0) + amount);

  let rest = total;

  for (const [type, amount] of Object.entries(payments)) {
    if (config.preTaxTypes.includes(type) || !amount) continue;

    add(fieldOf(config, type), amount);
    rest -= amount;
  }

  if (rest > 0) add(config.defaultPay, rest);

  for (const field of [config.defaultPay, ...fields.keys()]) {
    if (rest >= 0) break;

    const take = Math.min(fields.get(field) ?? 0, -rest);

    fields.set(field, (fields.get(field) ?? 0) - take);
    rest += take;
  }

  return Object.fromEntries(
    [...fields]
      .filter(([, amount]) => amount > 0)
      .map(([field, amount]) => [field, toTugrik(amount)]),
  );
};

const detailOf = (line: Line, share: number) => {
  const prepaid = Math.round(line.amount * share);

  return {
    count: line.quantity,
    amount: toTugrik(line.amount - prepaid),
    discount: toTugrik(line.discount + prepaid),
    inventoryCode: line.productCode,
    otherCode: line.otherCode,
    workerEmail: line.workerEmail ?? undefined,
    taxRule: line.taxRule,
  };
};

const ymd = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ulaanbaatar',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** A date as Erkhet takes it: the day in Ulaanbaatar. */
export const erkhetDate = (date: Date) => ymd.format(date);

/** A deal's dates the stage's date kind picks from. */
export interface DealDates {
  createdAt: Date;
  stageChangedAt: Date;
  closeDate: Date | null;
}

/** The document's date; `checkDate` asks Erkhet to keep the date of its first sync. */
export const dateOf = (kind: (typeof ERKHET_DATE_KINDS)[number], dates: DealDates, now: Date) => {
  const pick: Record<typeof kind, Date> = {
    now,
    lastMove: dates.stageChangedAt,
    created: dates.createdAt,
    closeOrCreated: dates.closeDate ?? dates.createdAt,
    closeOrMove: dates.closeDate ?? dates.stageChangedAt,
    firstOrMove: dates.stageChangedAt,
    firstOrCreated: dates.createdAt,
  };

  return { date: erkhetDate(pick[kind]), checkDate: kind.startsWith('first') };
};

/** A sale: a deal entering a sale stage, or a paid POS order. */
export interface Sale {
  orderId: string;
  number: string;
  description: string;
  date: { date: string; checkDate: boolean };
  /** 1: a person, 3: a company with a registration number. */
  billType: 1 | 3;
  customerCode: string;
  workerEmail: string | null;
  hasVat: boolean;
  hasCityTax: boolean;
  lines: Line[];
  /** Paid by payment type, in the smallest unit. */
  payments: Record<string, number>;
}

/** Erkhet's `get-response-send-order-info` order. */
export const saleOrder = (sale: Sale, config: PayConfig) => {
  const share = prepaidShare(sale.payments, config);
  const details = sale.lines.map((line) => detailOf(line, share));

  const total = sale.lines.reduce(
    (sum, line) => sum + line.amount - Math.round(line.amount * share),
    0,
  );

  const taxed = (key: keyof TaxRule) => sale.lines.some((line) => line.taxRule[key]);

  return {
    ...sale.date,
    orderId: sale.orderId,
    number: sale.number,
    hasVat: sale.hasVat || taxed('taxType'),
    hasCitytax: sale.hasCityTax || taxed('citytaxPercent'),
    billType: sale.billType,
    customerCode: sale.customerCode,
    description: sale.description,
    workerEmail: sale.workerEmail ?? undefined,
    details,
    ...splitPayments(total, sale.payments, config),
  };
};

/** Erkhet's account and location for a branch and department's lines, by codes. */
export interface MoveRuleCodes {
  branchCode: string;
  departmentCode: string;
  account: string;
  location: string;
  moveAccount: string;
  moveLocation: string;
}

/** Erkhet's `get-response-inv-movement-info` order and its config. */
export const moveOrder = (
  sale: Pick<Sale, 'orderId' | 'number' | 'description' | 'date' | 'customerCode' | 'lines'>,
  rules: MoveRuleCodes[],
  defaultCustomer: string,
) => ({
  orderInfos: [
    {
      ...sale.date,
      orderId: sale.orderId,
      number: sale.number,
      customerCode: sale.customerCode || defaultCustomer,
      description: sale.description,
      details: sale.lines.map((line) => ({
        count: line.quantity,
        amount: toTugrik(line.amount),
        discount: toTugrik(line.discount),
        inventoryCode: line.productCode,
        otherCode: line.otherCode,
      })),
    },
  ],
  config: {
    defaultCustomer,
    catAccLocMap: rules.map((rule) => ({
      branch: rule.branchCode,
      department: rule.departmentCode,
      mainAccount: rule.account,
      mainLocation: rule.location,
      moveAccount: rule.moveAccount,
      moveLocation: rule.moveLocation,
      otherCode: `${rule.branchCode}_${rule.departmentCode}`,
    })),
  },
});

/**
 * Erkhet's `get-response-return-order` order. `note` annuls the sale; `sale`
 * and `full` post a return dated `now`, `full` with its payments too.
 */
export const returnOrder = (
  orderId: string,
  kind: (typeof ERKHET_RETURN_KINDS)[number],
  defaultPay: PayField,
  now: Date,
) =>
  kind === 'note'
    ? { orderId, returnKind: kind, defaultPay: 'debtAmount' }
    : { orderId, returnKind: kind, date: erkhetDate(now), defaultPay };

/** A POS order taken back: Erkhet removes its sale. */
export const posReturnOrder = (orderId: string, paidAt: Date | null) => ({
  orderId,
  returnKind: 'hard',
  ...(paidAt && { date: erkhetDate(paidAt) }),
});
