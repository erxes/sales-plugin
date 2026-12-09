import { ORPCError } from '@orpc/server';
import type { ForeignPayment } from '#/db/schema/deals.ts';
import type { PaymentType } from '#/db/schema/pipelines.ts';
import { paymentProgram } from '#/modules/loyalty/scores/pointPayments.ts';

/** What a deal was paid, and who for. */
interface Paid {
  currency: string;
  customerId: string | null;
  companyId: string | null;
  payments: Record<string, number>;
  foreignPayments: ForeignPayment[];
}

const refuse = (message: string): never => {
  throw new ORPCError('BAD_REQUEST', { message });
};

/** The pipeline's online payment types: core's invoices pay them, never a member's typing. */
export const onlineTypes = (types: PaymentType[]) =>
  new Set(types.filter((type) => type.online).map((type) => type.type));

/** Each payment with its currency, the deal's and the foreign ones together. */
const entriesOf = (paid: Paid) => [
  ...Object.entries(paid.payments).map(([type, amount]) => ({
    type,
    currency: paid.currency,
    amount,
  })),
  ...paid.foreignPayments,
];

const keyOf = (payment: { type: string; currency: string }) =>
  `${payment.type}\u0000${payment.currency}`;

/** The payments that are new or went up. */
const raised = (before: Paid | null, after: Paid) => {
  const was = new Map(before ? entriesOf(before).map((p) => [keyOf(p), p.amount]) : []);

  return entriesOf(after).filter((payment) => payment.amount > (was.get(keyOf(payment)) ?? 0));
};

/**
 * The deal's payments as a member sends them: online types keep what their invoices paid, and
 * a type paid nothing is left out.
 */
export const typedPayments = (
  types: PaymentType[],
  current: Record<string, number>,
  sent: Record<string, number>,
) => {
  const online = onlineTypes(types);

  return Object.fromEntries(
    [
      ...Object.entries(sent).filter(([type]) => !online.has(type)),
      ...Object.entries(current).filter(([type]) => online.has(type)),
    ].filter(([, amount]) => amount > 0),
  );
};

const assertForeign = (paid: Paid) => {
  const seen = new Set<string>();

  for (const payment of paid.foreignPayments) {
    if (payment.currency === paid.currency) {
      refuse(`A payment in ${paid.currency} goes with the deal's payments`);
    }

    if (seen.has(keyOf(payment))) {
      refuse(`${payment.type} is paid once per currency`);
    }

    seen.add(keyOf(payment));
  }
};

/**
 * Checks the payments a change raises against the pipeline's payment types: a type must be the
 * pipeline's or cash, a type for customers needs the deal's customer or company, a type that
 * takes the customer's code needs it, points pay in the deal's currency, and a type that never
 * splits pays alone.
 */
export const assertPayments = (
  types: PaymentType[],
  before: Paid | null,
  after: Paid,
  customerCode: string | undefined,
) => {
  const byType = new Map(types.map((type) => [type.type, type]));
  const up = raised(before, after);

  // Points pay from the deal's customer, else its company: paying more needs one. What a contact
  // core deleted since paid stays paid (`dealPointContacts`).
  const paysMoreWithPoints = up.some((payment) => paymentProgram(payment.type) !== null);

  if (paysMoreWithPoints && !after.customerId && !after.companyId) {
    refuse('Attach a customer or company to pay with points');
  }

  if (!up.length) return;

  assertForeign(after);

  for (const { type, currency } of up) {
    const config = byType.get(type);

    if (!config) {
      if (type !== 'cash') refuse(`${type} isn't a payment type of this pipeline`);

      continue;
    }

    if (config.programId && currency !== after.currency) {
      refuse(`${config.title} pays in ${after.currency} only`);
    }

    if (config.mustCustomer && !after.customerId && !after.companyId) {
      refuse(`${config.title} is only for a sale with a customer`);
    }

    if (config.requireCode && (!after.customerId || customerCode !== after.customerId)) {
      refuse(`${config.title} needs the customer's code`);
    }
  }

  const paying = entriesOf(after).filter((payment) => payment.amount > 0);
  const alone = paying.find((payment) => byType.get(payment.type)?.notSplit);

  if (alone && paying.length > 1) {
    refuse(
      `${byType.get(alone.type)?.title ?? alone.type} pays alone: take the other payments off`,
    );
  }
};
