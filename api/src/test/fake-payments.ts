import { randomUUID } from 'node:crypto';
import type { Invoice } from '@erxes/core-contract';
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

interface InvoiceInput {
  amount: number;
  currency?: string;
  description: string;
  referenceType: string;
  referenceId: string;
  metadata?: Record<string, unknown>;
  taxReceipt?: boolean;
}

export const fakePayments = (orgId: string) => ({
  createInvoice: async (input: InvoiceInput): Promise<Invoice> => {
    const id = randomUUID();
    const now = new Date();

    const invoice: Invoice = {
      id,
      gatewayId: 'gateway-test',
      method: 'gateway',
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
      createdAt: now.toISOString(),
      gatewayKind: 'test',
      refundable: { amount: 0, gateway: 'none' },
    };

    invoicesOf(orgId).set(id, invoice);

    return invoice;
  },
  getInvoice: async ({ id }: { id: string }) => {
    const invoice = invoicesOf(orgId).get(id);

    if (!invoice) throw new ORPCError('NOT_FOUND', { status: 404 });

    return invoice;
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
