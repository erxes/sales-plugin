import { inArray, eq, sql } from 'drizzle-orm';
import { EVENTS, TIMELINE_OF } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { type EventInput, publishEvents } from '#/db/core-functions.ts';
import { ebarimtReceipts } from '#/db/schema/ebarimt.ts';
import { behaviourOf } from '#/modules/ebarimt/config.ts';
import type { PosRef } from './config.ts';
import type { TillReceipt } from './schemas.ts';

// A POS hub issues its orders' receipts at the shop's PosAPI, which sales can't reach, and pushes
// them with the order. Sales keeps them beside its own (`issuer` till) under a key of the till's
// id, so a push sent again, or a receipt sent again after it failed, changes the same row.

/** The pushed order the receipts are for, and who the sale is about. */
export interface TillSale {
  id: string;
  number: string;
  userId: string | null;
  subject: Pick<EventInput, 'subjectType' | 'subjectId'>;
}

const keyOf = (posId: string, tillId: string) => `till:${posId}:${tillId}`;

/** What a receipt that went through at PosAPI tells core: issued, or given back. */
const eventOf = (
  sale: TillSale,
  saved: { id: string; kind: string; billId: string | null; totalAmount: number },
  returnOfId: string | null,
  sendEmail: boolean,
): EventInput => {
  const common = {
    ...sale.subject,
    entityType: TIMELINE_OF.pos_order,
    entityId: sale.id,
    ...(sale.userId && { actorUserId: sale.userId }),
  };

  const payload = {
    receiptId: saved.id,
    contentType: 'pos_order',
    contentId: sale.id,
    billId: saved.billId,
    totalAmount: saved.totalAmount,
  };

  return saved.kind === 'return'
    ? {
        ...common,
        type: EVENTS.ebarimtReturned,
        payload: { ...payload, returnOfId },
        summary: `eBarimt receipt ${saved.billId ?? ''} returned`,
        dedupeKey: `ebarimt.returned:${saved.id}`,
      }
    : {
        ...common,
        type: EVENTS.ebarimtIssued,
        payload: { ...payload, sendEmail },
        summary: `eBarimt receipt ${saved.billId ?? ''} issued`,
        dedupeKey: `ebarimt.issued:${saved.id}`,
      };
};

/**
 * Keeps the receipts the till pushed with the order, in its transaction, and tells core about each
 * one that went through since the last push. A key another order of the POS holds is left alone.
 */
export const saveTillReceipts = async (
  tx: Tx,
  { orgId, posId }: PosRef,
  sale: TillSale,
  receipts: TillReceipt[],
) => {
  if (!receipts.length) return;

  const before = new Map(
    (
      await tx
        .select({ key: ebarimtReceipts.key, status: ebarimtReceipts.status })
        .from(ebarimtReceipts)
        .where(
          inArray(
            ebarimtReceipts.key,
            receipts.map((receipt) => keyOf(posId, receipt.id)),
          ),
        )
    ).map((row) => [row.key, row.status]),
  );

  const { sendEmail } = await behaviourOf(tx);

  /** Saves one receipt; `idOf` gives sales' ids of the receipts saved before, by the till's. */
  const save = async (
    { id: tillId, returnOfId: tillReturnOfId, ...fields }: TillReceipt,
    idOf: Map<string, string>,
  ) => {
    const key = keyOf(posId, tillId);
    const returnOfId = tillReturnOfId ? (idOf.get(tillReturnOfId) ?? null) : null;

    const values = {
      ...fields,
      ebarimtId: fields.ebarimtId ?? null,
      inactiveAt: fields.inactiveAt ?? null,
      returnOfId,
    };

    const [saved] = await tx
      .insert(ebarimtReceipts)
      .values({
        ...values,
        orgId,
        key,
        issuer: 'till',
        contentType: 'pos_order',
        contentId: sale.id,
        number: sale.number,
        createdBy: sale.userId,
      })
      .onConflictDoUpdate({
        target: [ebarimtReceipts.orgId, ebarimtReceipts.key],
        set: { ...values, updatedAt: sql`now()` },
        setWhere: eq(ebarimtReceipts.contentId, sale.id),
      })
      .returning({
        id: ebarimtReceipts.id,
        kind: ebarimtReceipts.kind,
        status: ebarimtReceipts.status,
        billId: ebarimtReceipts.billId,
        totalAmount: ebarimtReceipts.totalAmount,
      });

    if (!saved) return [];

    const event =
      saved.status === 'success' && before.get(key) !== 'success'
        ? [eventOf(sale, saved, returnOfId, sendEmail)]
        : [];

    return [{ tillId, id: saved.id, event }];
  };

  // Receipts first: a return names the receipt it gives back by the till's id.
  const puts = await Promise.all(
    receipts.filter((receipt) => receipt.kind === 'put').map((one) => save(one, new Map())),
  );

  const idOf = new Map(puts.flat().map((saved) => [saved.tillId, saved.id]));

  const returns = await Promise.all(
    receipts.filter((receipt) => receipt.kind === 'return').map((one) => save(one, idOf)),
  );

  const events = [...puts, ...returns].flat().flatMap((saved) => saved.event);

  await publishEvents(tx, events);
};
