import { passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import { PLUGIN } from '#/config.ts';
import { core } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { pos } from '#/db/schema/pos.ts';
import { orgCurrency } from '#/modules/deals/catalog.ts';
import { activeGateways, invoiceGateway } from '#/modules/payments/payments.service.ts';
import { goneFromCore } from '#/modules/shared.ts';
import type { PosRef } from './config.ts';
import { TillInvoice } from './contract.ts';
import type { TillInvoiceCreate, TillInvoiceRef } from './schemas.ts';

// A till's online payment: core's invoice through one of the POS's gateways, for an order the
// till has not pushed yet (its reference is the till's id). The till shows its QR and links and
// asks after it until it is paid; the till issues the order's eBarimt receipt, so core issues none.

const REFERENCE_TYPE = 'pos_order';

/** The POS's name and the gateways it offers. */
const tillOf = ({ orgId, posId }: PosRef) =>
  withOrg(orgId, async (tx) => {
    const [found] = await tx
      .select({ name: pos.name, paymentGatewayIds: pos.paymentGatewayIds })
      .from(pos)
      .where(eq(pos.id, posId));

    if (!found) throw new ORPCError('NOT_FOUND', { message: 'The POS is gone' });

    return found;
  });

/** Asks core for an invoice through `gatewayId`, which the POS must offer. */
export const createTillInvoice = async (ref: PosRef, input: z.infer<typeof TillInvoiceCreate>) => {
  const [till, active, currency] = await Promise.all([
    tillOf(ref),
    activeGateways(ref.orgId),
    orgCurrency(ref.orgId),
  ]);

  const gatewayId = invoiceGateway(active, till.paymentGatewayIds, input.gatewayId);

  const invoice = await core
    .forOrg(ref.orgId)
    .payments.createInvoice({
      ...(gatewayId && { gatewayId }),
      amount: input.amount,
      currency,
      description: `${till.name} ${input.number}`.slice(0, 255),
      referenceType: REFERENCE_TYPE,
      referenceId: input.orderId,
      referenceNumber: input.number,
      metadata: { posId: ref.posId, number: input.number },
      taxReceipt: false,
    })
    .catch(passCoreError('payments'));

  return TillInvoice.parse(invoice);
};

/** The POS's own invoice as core has it now; NOT_FOUND for another's, or one core lost. */
const ownInvoice = async ({ orgId, posId }: PosRef, id: string) => {
  const invoice = await core
    .forOrg(orgId)
    .payments.getInvoice({ id })
    .catch(goneFromCore('payments'));

  if (
    !invoice ||
    invoice.source !== PLUGIN ||
    invoice.referenceType !== REFERENCE_TYPE ||
    invoice.metadata.posId !== posId
  ) {
    throw new ORPCError('NOT_FOUND', { message: 'No such invoice' });
  }

  return invoice;
};

/** Whether the payer paid: core asks the gateway about a waiting invoice. */
export const checkTillInvoice = async (ref: PosRef, { id }: z.infer<typeof TillInvoiceRef>) =>
  TillInvoice.parse(await ownInvoice(ref, id));

/** The cashier backed out: a waiting invoice is cancelled; any other stays as it is. */
export const cancelTillInvoice = async (ref: PosRef, { id }: z.infer<typeof TillInvoiceRef>) => {
  const invoice = await ownInvoice(ref, id);

  if (invoice.status !== 'pending') return TillInvoice.parse(invoice);

  return TillInvoice.parse(
    await core.forOrg(ref.orgId).payments.cancelInvoice({ id }).catch(passCoreError('payments')),
  );
};
