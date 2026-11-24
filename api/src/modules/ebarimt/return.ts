import { eq } from 'drizzle-orm';
import { EVENTS, TIMELINE_OF } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { publishEvent } from '#/db/core-functions.ts';
import { ebarimtReceipts } from '#/db/schema/ebarimt.ts';
import { logger } from '#/logger.ts';
import { ebarimtConfigsOf, pickEbarimt } from '#/modules/payments/payments.service.ts';
import { noTaxpayer } from './config.ts';
import { type Outcome, type Receipt, update } from './issue.ts';
import { cancelUnissued, RETURNED_FIRST } from './queue.ts';
import { deleteReceipt } from './posapi.ts';
import { queueRecord, recordQuietly } from './register.ts';

/** The receipt being returned. */
const originalOf = (orgId: string, returnOfId: string | null) =>
  withOrg(orgId, async (tx) => {
    const [original] = returnOfId
      ? await tx.select().from(ebarimtReceipts).where(eq(ebarimtReceipts.id, returnOfId))
      : [];

    return original ?? null;
  });

/**
 * Core's eBarimt config whose PosAPI issued the receipt (the default's for one that names
 * none), while it is on; else why the return can't go, and whether asking again may help.
 */
const taxpayerOf = async (orgId: string, original: Receipt) => {
  try {
    const configs = await ebarimtConfigsOf(orgId);

    const taxpayer = original.ebarimtId
      ? (configs.find((config) => config.id === original.ebarimtId) ?? null)
      : pickEbarimt(configs);

    if (original.ebarimtId && !taxpayer) {
      return {
        taxpayer: null,
        error: 'The eBarimt config that issued it is gone from core',
        retryable: false,
      };
    }

    return taxpayer?.status === 'active'
      ? { taxpayer, error: null, retryable: false }
      : { taxpayer: null, error: noTaxpayer(taxpayer), retryable: false };
  } catch (error) {
    logger.warn({ err: error, orgId, receiptId: original.id }, 'eBarimt configs unreachable');

    return { taxpayer: null, error: 'Core could not be reached', retryable: true };
  }
};

/** What the return takes from its receipt: who it was for, its amounts and its bill. */
const copied = (original: Receipt) => ({
  type: original.type,
  customerTin: original.customerTin,
  customerName: original.customerName,
  consumerNo: original.consumerNo,
  totalAmount: original.totalAmount,
  totalVat: original.totalVat,
  totalCityTax: original.totalCityTax,
  billId: original.billId,
  billDate: original.billDate,
  ebarimtId: original.ebarimtId,
  request: { id: original.billId, date: original.billDate },
});

/**
 * Returns a claimed return's receipt through PosAPI. While that receipt is still being issued
 * the return waits: it is let go and comes back retryable. A receipt that never reached PosAPI,
 * or was replaced since, leaves nothing to return. Call it outside a transaction; a failure is
 * stored on the return, never thrown.
 */
export const returnReceipt = async (orgId: string, giveBack: Receipt): Promise<Outcome> => {
  const original = await originalOf(orgId, giveBack.returnOfId);

  const settle = (fields: Partial<Receipt>) =>
    withOrg(orgId, (tx) => update(tx, giveBack.id, fields));

  // A receipt that failed may still be retried: cancel it, or wait when a retry took it first.
  const unissued =
    original?.status === 'failed' && !original.inactiveAt
      ? await withOrg(orgId, (tx) =>
          cancelUnissued(tx, eq(ebarimtReceipts.id, original.id), RETURNED_FIRST),
        )
      : null;

  if (original?.status === 'pending' || unissued?.length === 0) {
    return { receipt: await settle({ sentAt: null }), retryable: true };
  }

  if (
    !original ||
    original.status !== 'success' ||
    original.inactiveAt ||
    !original.billId ||
    !original.billDate
  ) {
    return {
      receipt: await settle({
        status: 'unsent',
        error: 'Nothing to return: the receipt was never issued, or was replaced',
      }),
      retryable: false,
    };
  }

  const found = await taxpayerOf(orgId, original);

  if (!found.taxpayer) {
    return {
      receipt: await settle({ ...copied(original), status: 'failed', error: found.error }),
      retryable: found.retryable,
    };
  }

  const failure = await deleteReceipt(found.taxpayer.posApiUrl, {
    id: original.billId,
    date: original.billDate,
  });

  if (failure) {
    logger.warn({ orgId, receiptId: original.id, error: failure.error }, 'eBarimt return failed');

    return {
      receipt: await settle({ ...copied(original), status: 'failed', error: failure.error }),
      retryable: !failure.reached,
    };
  }

  const receipt = await withOrg(orgId, async (tx) => {
    await update(tx, original.id, { inactiveAt: new Date() });
    await publishEvent(tx, {
      type: EVENTS.ebarimtReturned,
      payload: {
        receiptId: giveBack.id,
        returnOfId: original.id,
        contentType: original.contentType,
        contentId: original.contentId,
        billId: original.billId,
        totalAmount: original.totalAmount,
      },
      summary: `eBarimt receipt ${original.billId ?? ''} returned`,
      entityType: TIMELINE_OF[original.contentType],
      entityId: original.contentId,
      ...(giveBack.createdBy && { actorUserId: giveBack.createdBy }),
    });

    await queueRecord(tx, orgId, giveBack.id);

    return update(tx, giveBack.id, { ...copied(original), status: 'success', error: null });
  });

  await recordQuietly(orgId, [giveBack.id]);

  return { receipt, retryable: false };
};
