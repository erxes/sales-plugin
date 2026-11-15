import { and, eq } from 'drizzle-orm';
import { EVENTS, TIMELINE_OF } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { publishEvent } from '#/db/core-functions.ts';
import { ebarimtReceipts } from '#/db/schema/ebarimt.ts';
import { logger } from '#/logger.ts';
import { enabledSettings } from './config.ts';
import { activeReceipts, type Receipt, retry } from './issue.ts';
import { deleteReceipt } from './posapi.ts';

export interface ReturnRequest {
  contentType: Receipt['contentType'];
  contentId: string;
  /** Names the return event; each receipt is returned once per key. */
  key: string;
  userId: string | null;
  /** Only this receipt; none: every active receipt of the sale. */
  receiptId?: string;
}

/** Claims a return row for each active receipt; a receipt already being returned is skipped. */
const claimReturns = (orgId: string, request: ReturnRequest) =>
  withOrg(orgId, async (tx) => {
    const settings = await enabledSettings(tx);

    if (!settings) return null;

    const originals = await tx
      .select()
      .from(ebarimtReceipts)
      .where(
        and(
          activeReceipts(request.contentType, request.contentId),
          request.receiptId ? eq(ebarimtReceipts.id, request.receiptId) : undefined,
        ),
      );

    if (!originals.length) return { url: settings.posApiUrl, claimed: [] };

    const rows = await tx
      .insert(ebarimtReceipts)
      .values(
        originals.map((original): typeof ebarimtReceipts.$inferInsert => ({
          orgId,
          key: `${request.key}:${original.id}`,
          kind: 'return',
          contentType: original.contentType,
          contentId: original.contentId,
          stageId: original.stageId,
          number: original.number,
          type: original.type,
          customerTin: original.customerTin,
          customerName: original.customerName,
          totalAmount: original.totalAmount,
          totalVat: original.totalVat,
          totalCityTax: original.totalCityTax,
          billId: original.billId,
          billDate: original.billDate,
          returnOfId: original.id,
          request: { id: original.billId, date: original.billDate },
          createdBy: request.userId,
        })),
      )
      .onConflictDoUpdate({
        target: [ebarimtReceipts.orgId, ebarimtReceipts.key],
        ...retry,
      })
      .returning({ id: ebarimtReceipts.id, returnOfId: ebarimtReceipts.returnOfId });

    const byOriginal = new Map(originals.map((original) => [original.id, original]));

    const claimed = rows.flatMap(({ id, returnOfId }) => {
      const original = returnOfId ? byOriginal.get(returnOfId) : undefined;

      return original ? [{ original, returnId: id }] : [];
    });

    return { url: settings.posApiUrl, claimed };
  });

/**
 * Returns the sale's issued receipts through PosAPI. Like `issueReceipt`, call
 * it after the change has committed; a failed return is stored and logged,
 * never thrown. Returns the return rows.
 */
export const returnReceipts = async (orgId: string, request: ReturnRequest) => {
  const prepared = await claimReturns(orgId, request);

  if (!prepared) return [];

  const results = await Promise.all(
    prepared.claimed.map(async ({ original, returnId }) => {
      const error =
        original.billId && original.billDate
          ? await deleteReceipt(prepared.url, { id: original.billId, date: original.billDate })
          : 'The receipt has no PosAPI date to return it by';

      if (error) logger.warn({ orgId, receiptId: original.id, error }, 'eBarimt return failed');

      const [row] = await withOrg(orgId, async (tx) => {
        if (!error) {
          await tx
            .update(ebarimtReceipts)
            .set({ inactiveAt: new Date(), updatedAt: new Date() })
            .where(eq(ebarimtReceipts.id, original.id));
          await publishEvent(tx, {
            type: EVENTS.ebarimtReturned,
            payload: {
              receiptId: returnId,
              returnOfId: original.id,
              contentType: original.contentType,
              contentId: original.contentId,
              billId: original.billId,
              totalAmount: original.totalAmount,
            },
            summary: `eBarimt receipt ${original.billId ?? ''} returned`,
            entityType: TIMELINE_OF[original.contentType],
            entityId: original.contentId,
            ...(request.userId && { actorUserId: request.userId }),
          });
        }

        return tx
          .update(ebarimtReceipts)
          .set({ status: error ? 'failed' : 'success', error, updatedAt: new Date() })
          .where(eq(ebarimtReceipts.id, returnId))
          .returning();
      });

      return row;
    }),
  );

  return results.filter((row): row is Receipt => Boolean(row));
};
