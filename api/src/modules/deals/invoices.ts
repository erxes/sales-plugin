import { type DeliveredEvent, passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, desc, eq, sql, sum } from 'drizzle-orm';
import { z } from 'zod';
import { PLUGIN } from '#/config.ts';
import { core, permission } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { dealInvoices, deals, type INVOICE_STATUSES } from '#/db/schema/deals.ts';
import { callsCore, reads, readsCore } from '#/orpc.ts';
import {
  activeGateways,
  invoiceGateway,
  offeredGateways,
} from '#/modules/payments/payments.service.ts';
import { OfferedGateway } from '#/modules/payments/schemas.ts';
import { assertStageAllows } from '#/modules/pipelines/visibility.ts';
import { columnsOf, found, goneFromCore, Id } from '#/modules/shared.ts';
import { dealFor } from './deals.service.ts';
import { lockDeal } from './lines.service.ts';
import { foreignPaid, ratesOf } from './rates.service.ts';
import { DealInvoice, Money } from './schemas.ts';

// A deal's online payment types are paid by invoices core's payment gateways make (QPay, …).
// Core tells the plugin when one is paid, refunded, cancelled or expires; what an invoice paid,
// less its refunds, is its payment type's payment on the deal.

const REFERENCE_TYPE = 'deal';
const columns = columnsOf(dealInvoices);
const one = found('invoice');
const view = permission('deal.view');

type Status = (typeof INVOICE_STATUSES)[number];

/** What the payer scans or opens. */
const Payment = z.object({
  qrText: z.string().nullable(),
  qrImage: z.string().nullable(),
  shortUrl: z.string().nullable(),
  links: z.array(z.object({ name: z.string(), logo: z.string().nullable(), link: z.string() })),
});

const WithPayment = DealInvoice.extend({ payment: Payment });

/** What core's invoice events carry about an invoice of this plugin. */
const InvoiceEvent = z.object({
  invoiceId: z.string(),
  source: z.string(),
  referenceType: z.string(),
  referenceId: z.string(),
  amount: z.int(),
  currency: z.string(),
  paidAmount: z.int().optional(),
  refundedAmount: z.int().optional(),
  metadata: z.object({ paymentType: z.string(), createdBy: z.string() }).partial().optional(),
});

const STATUS_OF = new Map<string, Status>([
  ['core.payment.paid', 'paid'],
  ['core.payment.cancelled', 'cancelled'],
  ['core.payment.expired', 'expired'],
  ['core.payment.refunded', 'refunded'],
]);

/** A change to an invoice, as core reports it. */
interface Settled {
  status: Status;
  paidAmount?: number;
  refundedAmount?: number;
}

/** The type's payment on the deal: what its invoices paid, less refunds. */
const restatePaid = async (tx: Tx, dealId: string, paymentType: string) => {
  const [row] = await tx
    .select({
      paid: sum(
        sql`greatest(${dealInvoices.paidAmount} - ${dealInvoices.refundedAmount}, 0)`,
      ).mapWith(Number),
    })
    .from(dealInvoices)
    .where(and(eq(dealInvoices.dealId, dealId), eq(dealInvoices.paymentType, paymentType)));

  const paid = row?.paid ?? 0;

  await tx
    .update(deals)
    .set({
      payments:
        paid > 0
          ? sql`${deals.payments} || jsonb_build_object(${paymentType}::text, ${paid}::bigint)`
          : sql`${deals.payments} - ${paymentType}::text`,
    })
    .where(eq(deals.id, dealId));
};

/**
 * The invoice's status after core's report: refunded once refunds reach what it paid, paid
 * while it has paid, and a waiting one takes any end. A late report never undoes a later one.
 */
const nextStatus = (current: Status, reported: Status, paid: number, refunded: number) => {
  if (paid > 0 && refunded >= paid) return 'refunded';

  if (paid > 0) return 'paid';

  return current === 'pending' ? reported : current;
};

/** Writes what core reports about the invoice, and restates its type's payment on the deal. */
const settle = async (tx: Tx, invoice: typeof dealInvoices.$inferSelect, change: Settled) => {
  const paidAmount =
    change.paidAmount ?? (change.status === 'paid' ? invoice.amount : invoice.paidAmount);

  const refundedAmount = change.refundedAmount ?? invoice.refundedAmount;

  await tx
    .update(dealInvoices)
    .set({
      status: nextStatus(invoice.status, change.status, paidAmount, refundedAmount),
      paidAmount,
      refundedAmount,
    })
    .where(eq(dealInvoices.id, invoice.id));

  await restatePaid(tx, invoice.dealId, invoice.paymentType);
};

/** An invoice event from core: settles the deal's invoice it names, if it is this plugin's. */
export const applyInvoiceEvent = async (event: DeliveredEvent) => {
  const status = STATUS_OF.get(event.type);
  const parsed = InvoiceEvent.safeParse(event.data.payload);

  if (!status || !parsed.success) return;

  const { data } = parsed;
  const paymentType = data.metadata?.paymentType;

  if (data.source !== PLUGIN || data.referenceType !== REFERENCE_TYPE || !paymentType) return;

  await withOrg(event.organizationId, async (tx) => {
    await lockDeal(tx, data.referenceId);

    const [deal] = await tx
      .select({ id: deals.id })
      .from(deals)
      .where(eq(deals.id, data.referenceId));

    // A deleted deal took its invoices with it.
    if (!deal) return;

    // Core may tell before the invoice's own row committed: the event brings what it needs.
    await tx
      .insert(dealInvoices)
      .values({
        id: data.invoiceId,
        orgId: event.organizationId,
        dealId: deal.id,
        paymentType,
        amount: data.amount,
        currency: data.currency,
        createdBy: data.metadata?.createdBy ?? 'core',
      })
      .onConflictDoNothing();

    const invoice = one(
      await tx.select().from(dealInvoices).where(eq(dealInvoices.id, data.invoiceId)),
    );

    await settle(tx, invoice, {
      status,
      paidAmount: data.paidAmount,
      refundedAmount: data.refundedAmount,
    });
  });
};

/**
 * Asks core for an invoice for one of the pipeline's online payment types; the payer pays it
 * by its QR or link. It goes through `gatewayId` (one the pipeline offers), else the pipeline's
 * only gateway, else core's default. It may ask for no more than the deal has left to pay,
 * counting invoices still waiting.
 */
const create = callsCore(permission('deal.manage'))
  .route({
    summary: "Create a payment invoice in core for up to a deal's unpaid amount, in smallest unit",
  })
  .input(
    z.object({
      dealId: Id,
      paymentType: z.string().max(50),
      amount: Money.min(1),
      gatewayId: Id.optional(),
    }),
  )
  .output(WithPayment)
  .handler(async ({ input, context: { member, inOrg } }) => {
    const { deal, stage, pipeline, waiting, rates } = await withOrg(member.orgId, async (tx) => {
      const [pending] = await tx
        .select({ amount: sum(dealInvoices.amount).mapWith(Number) })
        .from(dealInvoices)
        .where(and(eq(dealInvoices.dealId, input.dealId), eq(dealInvoices.status, 'pending')));

      return {
        ...(await dealFor(tx, member, input.dealId)),
        waiting: pending?.amount ?? 0,
        rates: await ratesOf(tx, input.dealId),
      };
    });

    assertStageAllows(member, stage.canEditMemberIds, 'edit deals in');

    const type = pipeline.paymentTypes.find(
      (paymentType) => paymentType.type === input.paymentType && paymentType.online,
    );

    if (!type) {
      throw new ORPCError('BAD_REQUEST', {
        message: `${input.paymentType} isn't an online payment type of this pipeline`,
      });
    }

    if (type.mustCustomer && !deal.customerId && !deal.companyId) {
      throw new ORPCError('BAD_REQUEST', {
        message: `${type.title} is only for a sale with a customer`,
      });
    }

    // Payments in other currencies count at the deal's rates.
    const paid =
      Object.values(deal.payments).reduce((total, amount) => total + amount, 0) +
      foreignPaid(deal, rates);

    if (input.amount > deal.totalAmount - paid - waiting) {
      throw new ORPCError('BAD_REQUEST', {
        message: 'The invoice asks for more than the deal has left to pay',
      });
    }

    const gatewayId = invoiceGateway(
      await activeGateways(member.orgId),
      pipeline.paymentGatewayIds,
      input.gatewayId,
    );

    const invoice = await core
      .forOrg(member.orgId)
      .payments.createInvoice({
        ...(gatewayId && { gatewayId }),
        amount: input.amount,
        currency: deal.currency,
        description: (deal.number ? `${deal.number} ${deal.name}` : deal.name).slice(0, 255),
        referenceType: REFERENCE_TYPE,
        referenceId: deal.id,
        ...(deal.number && { referenceNumber: deal.number }),
        metadata: { paymentType: type.type, createdBy: member.userId },
        // Sales issues its own eBarimt receipts for the deal.
        taxReceipt: false,
      })
      .catch(passCoreError('payments'));

    const row = await inOrg(async (tx) => {
      await tx
        .insert(dealInvoices)
        .values({
          id: invoice.id,
          orgId: member.orgId,
          dealId: deal.id,
          paymentType: type.type,
          amount: invoice.amount,
          currency: invoice.currency,
          createdBy: member.userId,
        })
        .onConflictDoNothing();

      return one(
        await tx.select(columns).from(dealInvoices).where(eq(dealInvoices.id, invoice.id)),
      );
    });

    return { ...row, payment: invoice.payment };
  });

/** The deal's invoices, newest first. */
const list = reads(view)
  .route({ summary: "List a deal's payment invoices, newest first" })
  .input(z.object({ dealId: Id }))
  .output(z.array(DealInvoice))
  .handler(async ({ input, context: { tx, member } }) => {
    await dealFor(tx, member, input.dealId);

    return tx
      .select(columns)
      .from(dealInvoices)
      .where(eq(dealInvoices.dealId, input.dealId))
      .orderBy(desc(dealInvoices.createdAt));
  });

/**
 * An invoice with its QR and links, as core has it now: core checks a waiting one with its
 * gateway, and what it says is written here as its event would.
 */
const get = readsCore(view)
  .route({
    summary: 'Get one invoice with its QR and payment links, checking its status with core first',
  })
  .input(z.object({ id: Id }))
  .output(WithPayment)
  .handler(async ({ input, context: { member, inOrg } }) => {
    const saved = await withOrg(member.orgId, async (tx) => {
      const invoice = one(
        await tx.select().from(dealInvoices).where(eq(dealInvoices.id, input.id)),
      );

      await dealFor(tx, member, invoice.dealId);

      return invoice;
    });

    const invoice = await core
      .forOrg(member.orgId)
      .payments.getInvoice({ id: input.id })
      .catch(goneFromCore('payments'));

    if (!invoice) throw new ORPCError('NOT_FOUND', { message: 'Core no longer has the invoice' });

    const row = await inOrg(async (tx) => {
      await lockDeal(tx, saved.dealId);

      const current = one(
        await tx.select().from(dealInvoices).where(eq(dealInvoices.id, input.id)),
      );

      await settle(tx, current, {
        status: invoice.status,
        paidAmount: invoice.paidAmount ?? undefined,
        refundedAmount: invoice.refundedAmount,
      });

      return one(await tx.select(columns).from(dealInvoices).where(eq(dealInvoices.id, input.id)));
    });

    return { ...row, payment: invoice.payment };
  });

/**
 * The gateways the deal's invoices may go through: its pipeline's, in its order, or every active
 * one when it picked none (`own` false: leaving the pick empty uses core's default).
 */
const gateways = readsCore(view)
  .route({ summary: "List the payment gateways a deal's invoices may go through, in order" })
  .input(z.object({ dealId: Id }))
  .output(z.object({ gateways: z.array(OfferedGateway), own: z.boolean() }))
  .handler(async ({ input, context: { member } }) => {
    const { pipeline } = await withOrg(member.orgId, (tx) => dealFor(tx, member, input.dealId));

    return offeredGateways(await activeGateways(member.orgId), pipeline.paymentGatewayIds);
  });

export const invoiceProcedures = { create, list, get, gateways };
