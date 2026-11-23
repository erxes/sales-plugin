import { and, count, eq, inArray, isNotNull, lt } from 'drizzle-orm';
import { z } from 'zod';
import { savePos } from '#/configs/stored.ts';
import { db } from '#/db/client.ts';
import { covers, orders, poses } from '#/db/schema.ts';
import { logger } from '#/logger.ts';
import { tillProcedure } from '#/orders/orders.ts';
import { OrderRow } from '#/orders/shapes.ts';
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

/** Sends what is waiting now, and refused orders again. */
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
    await pushOutbox(till.posId);

    return { ok: true };
  });

/** Deletes orders sales has, paid before the day given, to keep the hub small. */
const deleteOrders = tillProcedure
  .input(z.object({ before: z.coerce.date() }))
  .output(z.object({ deleted: z.int().min(0) }))
  .handler(async ({ context: { till }, input }) => {
    const deleted = await db
      .delete(orders)
      .where(
        and(
          eq(orders.posId, till.posId),
          eq(orders.syncState, 'synced'),
          isNotNull(orders.paidAt),
          lt(orders.paidAt, input.before),
        ),
      )
      .returning({ id: orders.id });

    return { deleted: deleted.length };
  });

export const syncProcedures = { status, now, deleteOrders };

const quietly = (job: string, run: () => Promise<unknown>) =>
  run().catch((error: unknown) => {
    logger.warn({ err: error, job }, 'sync waits for the next round');
  });

/** Pushes the outbox every 30 s and pulls each POS's config every hour; stop() ends both. */
export const startSync = () => {
  const push = setInterval(() => void quietly('push', () => pushOutbox()), PUSH_EVERY);

  const pull = setInterval(
    () =>
      void quietly('pull', async () => {
        const all = await db.select({ token: poses.token }).from(poses);

        await Promise.all(all.map((pos) => savePos(pos.token)));
      }),
    PULL_EVERY,
  );

  return () => {
    clearInterval(push);
    clearInterval(pull);
  };
};
