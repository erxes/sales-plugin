import { randomUUID } from 'node:crypto';
import type { Invoice, PaymentGateway } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';

/** Core's invoices in memory, per organisation, for `fakeCore`. */
const invoices = new Map<string, Map<string, Invoice>>();

const invoicesOf = (orgId: string) => {
  let found = invoices.get(orgId);

  if (!found) {
    found = new Map();
    invoices.set(orgId, found);
  }

  return found;
};

/** Core's connected payment gateways, per organisation, oldest first. */
const gateways = new Map<string, PaymentGateway[]>();

const gatewaysOf = (orgId: string) => gateways.get(orgId) ?? [];

/** Connects a payment gateway in core, as Settings › Integrations would. */
export const addGateway = (
  orgId: string,
  fields: Partial<PaymentGateway> & { name: string },
): PaymentGateway => {
  const gateway: PaymentGateway = {
    id: randomUUID(),
    key: 'qpay',
    integrationName: 'QPay',
    pays: 'bank-qr',
    status: 'active',
    settings: {},
    ownerId: null,
    createdAt: new Date().toISOString(),
    ...fields,
  };

  gateways.set(orgId, [...gatewaysOf(orgId), gateway]);

  return gateway;
};

interface InvoiceInput {
  gatewayId?: string;
  amount: number;
  currency?: string;
  description: string;
  referenceType: string;
  referenceId: string;
  metadata?: Record<string, unknown>;
  taxReceipt?: boolean;
}

export const fakePayments = (orgId: string) => ({
  gateways: async () => ({ data: gatewaysOf(orgId) }),
  createInvoice: async (input: InvoiceInput): Promise<Invoice> => {
    if (input.gatewayId && !gatewaysOf(orgId).some((gateway) => gateway.id === input.gatewayId)) {
      throw new ORPCError('BAD_REQUEST', { status: 400, message: 'No such gateway' });
    }

    const id = randomUUID();
    const now = new Date();

    const invoice: Invoice = {
      id,
      // None asked for: the organisation's default.
      gatewayId: input.gatewayId ?? 'gateway-test',
      method: 'gateway',
      methodSplit: null,
      source: 'sales',
      referenceType: input.referenceType,
      referenceId: input.referenceId,
      amount: input.amount,
      currency: input.currency ?? 'MNT',
      description: input.description,
      status: 'pending',
      payment: {
        qrText: `qr:${id}`,
        qrImage: null,
        shortUrl: `https://pay.test/${id}`,
        links: [],
        inApp: null,
        bankTransfer: null,
      },
      metadata: input.metadata ?? {},
      lines: [],
      taxBuyer: null,
      taxReceipt: input.taxReceipt ?? true,
      ebarimtId: null,
      paidAmount: null,
      refundedAmount: 0,
      expiresAt: new Date(now.getTime() + 30 * 60_000).toISOString(),
      paidAt: null,
      // Sales' invoices pay with money only: no points share.
      pointsWalletId: null,
      pointsAmount: null,
      pointsPayerType: null,
      pointsPayerId: null,
      pointsHoldId: null,
      pointsEntryId: null,
      createdAt: now.toISOString(),
      gatewayKind: 'test',
      refundable: { amount: 0, gateway: 'none' },
      points: null,
    };

    invoicesOf(orgId).set(id, invoice);

    return invoice;
  },
  getInvoice: async ({ id }: { id: string }) => {
    const invoice = invoicesOf(orgId).get(id);

    if (!invoice) throw new ORPCError('NOT_FOUND', { status: 404 });

    return invoice;
  },
  cancelInvoice: async ({ id }: { id: string }) => {
    const invoice = invoicesOf(orgId).get(id);

    if (!invoice) throw new ORPCError('NOT_FOUND', { status: 404 });

    const cancelled = { ...invoice, status: 'cancelled' as const };

    invoicesOf(orgId).set(id, cancelled);

    return cancelled;
  },
});

/** The invoices the plugin asked core for in an organisation, oldest first. */
export const coreInvoices = (orgId: string) => [...invoicesOf(orgId).values()];

/** The payer paying the invoice at its gateway, as core records it. */
export const payInvoice = (orgId: string, id: string) => {
  const invoice = invoicesOf(orgId).get(id);

  if (!invoice) throw new Error(`No invoice ${id}`);

  const paid = {
    ...invoice,
    status: 'paid' as const,
    paidAmount: invoice.amount,
    paidAt: new Date().toISOString(),
  };

  invoicesOf(orgId).set(id, paid);

  return paid;
};

/** A refund core made on the invoice: `amount` more of it given back. */
export const refundInvoice = (orgId: string, id: string, amount: number) => {
  const invoice = invoicesOf(orgId).get(id);

  if (!invoice) throw new Error(`No invoice ${id}`);

  const refundedAmount = invoice.refundedAmount + amount;

  const refunded = {
    ...invoice,
    refundedAmount,
    status: refundedAmount >= (invoice.paidAmount ?? 0) ? ('refunded' as const) : invoice.status,
  };

  invoicesOf(orgId).set(id, refunded);

  return refunded;
};
