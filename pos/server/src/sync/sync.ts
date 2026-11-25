import { ORPCError } from '@orpc/server';
import { and, count, eq, inArray, isNotNull, lt } from 'drizzle-orm';
import { z } from 'zod';
import { savePos, storedPos } from '#/configs/stored.ts';
import { reopenSentBack, reopenSentBackQuietly } from '#/covers/reopen.ts';
import { db } from '#/db/client.ts';
import { covers, orders, poses } from '#/db/schema.ts';
import { logger } from '#/logger.ts';
import { tillProcedure } from '#/orders/orders.ts';
import { OrderRow } from '#/orders/shapes.ts';
import { refetchRemainders } from '#/remainders/remainders.ts';
import { pushOutbox } from './push.ts';

const PUSH_EVERY = 30_000;
const PULL_EVERY = 60 * 60_000;

const SyncStatus = z.object({
  pending: z.int().min(0),
  synced: z.int().min(0),
  refused: z.array(
    OrderRow.pick({ id: true, number: true }).extend({ error: OrderRow.shape.syncError }),
  ),
  coversWaiting: z.int().min(0),
});

/**
 * Fetches the stock again for each POS (only `posId`, when given) that shows or checks it, so
 * what sold online, or at another till, reaches the stock the hub keeps. A POS whose stock can't
 * be fetched keeps what it had and is logged.
 */
const refetchKeptStock = async (posId?: string) => {
  const targets = await db
    .select({ id: poses.id })
    .from(poses)
    .where(posId ? eq(poses.id, posId) : undefined);

  await Promise.all(
    targets.map(async ({ id }) => {
      try {
        const pos = await storedPos(id);
        const { showRemainder, checkRemainder } = pos.config.pos;

        if (showRemainder || checkRemainder) {
          await refetchRemainders({ posId: id, token: pos.token, config: pos.config });
        }
      } catch (error) {
        logger.warn({ err: error, posId: id }, 'stock not fetched after the sync');
      }
    }),
  );
};

/** Pushes the outbox (one POS's, when given), then fetches the stock it keeps again. */
const syncOnce = async (posId?: string) => {
  await pushOutbox(posId);
  await refetchKeptStock(posId);
};

/** What the hub still has to send, and what sales refused. */
const status = tillProcedure.output(SyncStatus).handler(async ({ context: { till } }) => {
  const states = await db
    .select({ state: orders.syncState, value: count() })
    .from(orders)
    .where(eq(orders.posId, till.posId))
    .groupBy(orders.syncState);

  const refused = await db
    .select({ id: orders.id, number: orders.number, error: orders.syncError })
    .from(orders)
    .where(and(eq(orders.posId, till.posId), eq(orders.syncState, 'refused')))
    .limit(50);

  const [coversWaiting] = await db
    .select({ value: count() })
    .from(covers)
    .where(and(eq(covers.posId, till.posId), inArray(covers.syncState, ['pending', 'refused'])));

  return {
    pending: states.find((one) => one.state === 'pending')?.value ?? 0,
    synced: states.find((one) => one.state === 'synced')?.value ?? 0,
    refused,
    coversWaiting: coversWaiting?.value ?? 0,
  };
});

/**
 * Sends what is waiting now and refused orders again, fetches the stock again, and opens the
 * cash-ups erxes sent back.
 */
const now = tillProcedure
  .output(z.object({ ok: z.boolean() }))
  .handler(async ({ context: { till } }) => {
    await db
      .update(orders)
      .set({ syncState: 'pending' })
      .where(and(eq(orders.posId, till.posId), eq(orders.syncState, 'refused')));
    await db
      .update(covers)
      .set({ syncState: 'pending' })
      .where(and(eq(covers.posId, till.posId), eq(covers.syncState, 'refused')));
    await syncOnce(till.posId);
    await reopenSentBackQuietly(till.posId, till.token);

    return { ok: true };
  });

const BATCH = 500;

/**
 * The orders the cleanup may delete: ones a cash-up erxes has counted, ones no cashier took, and
 * a cashier's who has never made a cash-up. A cashier's orders not yet in a confirmed cash-up
 * stay, or it would count less than was sold.
 */
const deletable = async (posId: string, before: Date) => {
  const sent = await db
    .select({ id: orders.id, userId: orders.userId, paidAt: orders.paidAt })
    .from(orders)
    .where(
      and(
        eq(orders.posId, posId),
        eq(orders.syncState, 'synced'),
        isNotNull(orders.paidAt),
        lt(orders.paidAt, before),
      ),
    );

  const cashUps = await db
    .select({
      id: covers.id,
      userId: covers.userId,
      beginAt: covers.beginAt,
      endAt: covers.endAt,
      status: covers.status,
      syncState: covers.syncState,
    })
    .from(covers)
    .where(eq(covers.posId, posId));

  const counted = new Set<string>();

  const ids = sent.flatMap((order) => {
    const theirs = cashUps.filter((one) => one.userId === order.userId);

    const cover = theirs.find(
      (one) =>
        one.status === 'confirm' &&
        one.syncState === 'synced' &&
        order.paidAt &&
        one.beginAt <= order.paidAt &&
        order.paidAt <= one.endAt,
    );

    if (cover) counted.add(cover.id);

    return cover || !order.userId || !theirs.length ? [order.id] : [];
  });

  return { ids, covers: [...counted] };
};

/**
 * Deletes orders erxes already has, paid before the day given, to keep the hub small: an admin's
 * to do, and only the ones no cash-up still has to count (`deletable`). A cash-up whose orders
 * went is marked, so its amounts aren't fetched again from what is left.
 */
const deleteOrders = tillProcedure
  .input(z.object({ before: z.coerce.date() }))
  .output(z.object({ deleted: z.int().min(0) }))
  .handler(async ({ context: { till }, input }) => {
    if (!till.config.pos.adminIds.includes(till.userId)) {
      throw new ORPCError('FORBIDDEN', { message: 'Захиалгыг зөвхөн админ устгана' });
    }

    const found = await deletable(till.posId, input.before);

    await db.transaction(async (tx) => {
      const batches = Array.from({ length: Math.ceil(found.ids.length / BATCH) }, (_, index) =>
        found.ids.slice(index * BATCH, (index + 1) * BATCH),
      );

      await Promise.all(batches.map((ids) => tx.delete(orders).where(inArray(orders.id, ids))));

      if (found.covers.length) {
        await tx
          .update(covers)
          .set({ ordersDeletedAt: new Date() })
          .where(inArray(covers.id, found.covers));
      }
    });

    return { deleted: found.ids.length };
  });

export const syncProcedures = { status, now, deleteOrders };

const quietly = (job: string, run: () => Promise<unknown>) =>
  run().catch((error: unknown) => {
    logger.warn({ err: error, job }, 'sync waits for the next round');
  });

/**
 * Pushes the outbox every 30 s and then fetches the stock again; every hour pulls each POS's config, opens the cash-ups erxes sent
 * back, and sends again the ones it refused. stop() ends both.
 */
export const startSync = () => {
  const push = setInterval(() => void quietly('push', () => syncOnce()), PUSH_EVERY);

  const pull = setInterval(
    () =>
      void quietly('pull', async () => {
        const all = await db.select({ id: poses.id, token: poses.token }).from(poses);

        // A cash-up erxes refused goes again: what refused it may have passed.
        await db
          .update(covers)
          .set({ syncState: 'pending' })
          .where(eq(covers.syncState, 'refused'));

        await Promise.all(
          all.map(async (pos) => {
            await savePos(pos.token);
            await reopenSentBack(pos.id, pos.token);
          }),
        );
      }),
    PULL_EVERY,
  );

  return () => {
    clearInterval(push);
    clearInterval(pull);
  };
};
