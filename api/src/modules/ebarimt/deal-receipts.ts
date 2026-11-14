import { and, asc, eq } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { logger } from '#/logger.ts';
import type { FollowUp } from '#/orpc.ts';
import { stageAction } from './config.ts';
import { issueReceipt } from './issue.ts';
import { returnReceipts } from './return.ts';

/** The deal's used lines as a sale; null when the deal is gone. */
const saleOf = (orgId: string, dealId: string) =>
  withOrg(orgId, async (tx) => {
    const [deal] = await tx.select().from(deals).where(eq(deals.id, dealId));

    if (!deal) return null;

    const lines = await tx
      .select()
      .from(dealLines)
      .where(and(eq(dealLines.dealId, dealId), eq(dealLines.used, true)))
      .orderBy(asc(dealLines.order), asc(dealLines.createdAt));

    return { deal, lines };
  });

/** Issues the deal's receipt for `key`; see `issueReceipt`. */
export const issueDealReceipt = async (
  orgId: string,
  input: { dealId: string; stageId: string; key: string; userId: string | null },
) => {
  const sale = await saleOf(orgId, input.dealId);

  if (!sale) return null;

  const { deal, lines } = sale;

  return issueReceipt(orgId, {
    contentType: 'deal',
    contentId: deal.id,
    key: input.key,
    stageId: input.stageId,
    userId: input.userId,
    currency: deal.currency,
    content: {
      number: deal.number,
      date: new Date(),
      payments: deal.payments,
      customerId: deal.customerId,
      companyId: deal.companyId,
      properties: deal.properties,
      lines: lines.map((line) => ({
        id: line.id,
        productId: line.productId,
        name: line.name,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        discount: line.discount,
        amount: line.amount,
      })),
    },
  });
};

/**
 * When the deal has just entered a stage that issues or returns eBarimt
 * receipts, does that once the transaction commits. One stage entry acts once.
 * A failure is logged; it never fails the deal's change.
 */
export const queueDealReceipt = async (
  tx: Tx,
  { orgId, userId }: { orgId: string; userId: string },
  deal: { id: string; stageId: string; stageChangedAt: Date },
  afterCommit: (work: FollowUp) => void,
) => {
  const action = await stageAction(tx, deal.stageId);

  if (!action) return;

  const key = `deal:${deal.id}:${deal.stageId}:${deal.stageChangedAt.toISOString()}`;

  const work =
    action.kind === 'put'
      ? () => issueDealReceipt(orgId, { dealId: deal.id, stageId: deal.stageId, key, userId })
      : () => returnReceipts(orgId, { contentType: 'deal', contentId: deal.id, key, userId });

  afterCommit(() =>
    work().catch((error: unknown) => {
      logger.error({ err: error, orgId, dealId: deal.id }, 'eBarimt receipt for the deal failed');
    }),
  );
};
