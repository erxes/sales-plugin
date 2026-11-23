import { randomUUID } from 'node:crypto';
import { ORPCError } from '@orpc/server';
import { and, desc, eq, gt, gte, isNotNull, lte, ne, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '#/db/client.ts';
import { covers, orders } from '#/db/schema.ts';
import { writeLog } from '#/logs/write.ts';
import { tillProcedure } from '#/orders/orders.ts';
import type { Till } from '#/orders/save.ts';
import { CoverAmounts, CoverInput, CoverRow } from './shapes.ts';

const CoverId = z.object({ id: z.string().min(1) });

const isAdmin = (till: Till) => till.config.pos.adminIds.includes(till.userId);

/** A cash-up the cashier may see: their own, or any for an admin. */
const coverOf = async (till: Till, id: string) => {
  const [cover] = await db
    .select()
    .from(covers)
    .where(
      and(
        eq(covers.posId, till.posId),
        eq(covers.id, id),
        isAdmin(till) ? undefined : eq(covers.userId, till.userId),
      ),
    );

  if (!cover) throw new ORPCError('NOT_FOUND', { message: 'Хаалт олдсонгүй' });

  return cover;
};

const editable = async (till: Till, id: string) => {
  const cover = await coverOf(till, id);

  if (cover.status === 'confirm') {
    throw new ORPCError('CONFLICT', { message: 'Баталгаажсан хаалтыг засахгүй' });
  }

  return cover;
};

/** The cash-ups that ended in the range, newest first. */
const list = tillProcedure
  .input(
    z.object({
      from: z.coerce.date().optional(),
      to: z.coerce.date().optional(),
      page: z.int().min(1).default(1),
      perPage: z.int().min(1).max(100).default(20),
    }),
  )
  .output(z.array(CoverRow))
  .handler(({ context: { till }, input }) =>
    db
      .select()
      .from(covers)
      .where(
        and(
          eq(covers.posId, till.posId),
          isAdmin(till) ? undefined : eq(covers.userId, till.userId),
          input.from ? gte(covers.endAt, input.from) : undefined,
          input.to ? lte(covers.endAt, input.to) : undefined,
        ),
      )
      .orderBy(desc(covers.endAt))
      .limit(input.perPage)
      .offset((input.page - 1) * input.perPage),
  );

const detail = tillProcedure
  .input(CoverId)
  .output(CoverRow)
  .handler(({ context: { till }, input }) => coverOf(till, input.id));

/**
 * What the cashier's paid orders took by payment type since their last cash-up, up to `endAt`:
 * the amounts a new cash-up counts against. It begins where the last one ended, or at the first
 * of these orders.
 */
const amounts = tillProcedure
  .input(z.object({ id: z.string().optional(), endAt: z.coerce.date() }))
  .output(CoverAmounts)
  .handler(async ({ context: { till }, input }) => {
    const [last] = await db
      .select({ endAt: covers.endAt })
      .from(covers)
      .where(
        and(
          eq(covers.posId, till.posId),
          eq(covers.userId, till.userId),
          input.id ? ne(covers.id, input.id) : undefined,
        ),
      )
      .orderBy(desc(covers.endAt))
      .limit(1);

    const conditions: SQL[] = [
      eq(orders.posId, till.posId),
      eq(orders.userId, till.userId),
      isNotNull(orders.paidAt),
      ne(orders.status, 'return'),
      lte(orders.paidAt, input.endAt),
    ];

    if (last) conditions.push(gt(orders.paidAt, last.endAt));

    const paid = await db
      .select({
        cash: orders.cashAmount,
        mobile: orders.mobileAmount,
        other: orders.paidAmounts,
        paidAt: orders.paidAt,
      })
      .from(orders)
      .where(and(...conditions));

    const byType = new Map<string, number>();

    const add = (type: string, amount: number) => {
      if (amount) byType.set(type, (byType.get(type) ?? 0) + amount);
    };

    for (const order of paid) {
      add('cash', order.cash);
      add('mobile', order.mobile);

      for (const one of order.other) add(one.type, one.amount);
    }

    const first = paid
      .flatMap((order) => (order.paidAt ? [order.paidAt] : []))
      .reduce<Date | null>(
        (earliest, paidAt) => (earliest && earliest <= paidAt ? earliest : paidAt),
        null,
      );

    return {
      beginAt: last?.endAt ?? first ?? input.endAt,
      endAt: input.endAt,
      amounts: [...byType].map(([paidType, amount]) => ({ paidType, amount })),
    };
  });

/** Saves a cash-up: new without `id`, the same unconfirmed one again with it. */
const save = tillProcedure
  .input(CoverInput)
  .output(CoverRow)
  .handler(async ({ context: { till }, input }) => {
    const now = new Date();

    const fields = {
      beginAt: input.beginAt,
      endAt: input.endAt,
      description: input.description ?? null,
      details: input.details,
      updatedBy: till.userId,
      updatedAt: now,
    };

    if (input.id) {
      await editable(till, input.id);
      await db.update(covers).set(fields).where(eq(covers.id, input.id));

      return coverOf(till, input.id);
    }

    const id = randomUUID();

    await db
      .insert(covers)
      .values({ ...fields, id, posId: till.posId, userId: till.userId, createdAt: now });

    return coverOf(till, id);
  });

/** Confirms a cash-up; the outbox sends it to sales. */
const confirm = tillProcedure
  .input(CoverId)
  .output(CoverRow)
  .handler(async ({ context: { till }, input }) => {
    await editable(till, input.id);
    await db
      .update(covers)
      .set({
        status: 'confirm',
        syncState: 'pending',
        syncError: null,
        updatedBy: till.userId,
        updatedAt: new Date(),
      })
      .where(eq(covers.id, input.id));

    return coverOf(till, input.id);
  });

/** Deletes a cash-up not yet confirmed, logging what it held. */
const remove = tillProcedure
  .input(CoverId)
  .output(CoverId)
  .handler(async ({ context: { till }, input }) => {
    const cover = await editable(till, input.id);

    await db.transaction(async (tx) => {
      await tx.delete(covers).where(eq(covers.id, input.id));
      await writeLog(tx, {
        posId: till.posId,
        source: 'cover',
        action: 'delete',
        userId: till.userId,
        coverId: input.id,
        changes: (['beginAt', 'endAt', 'status', 'description', 'details'] as const).map(
          (field) => ({ field, oldValue: cover[field], newValue: null }),
        ),
      });
    });

    return { id: input.id };
  });

export const coverProcedures = { list, detail, amounts, save, confirm, remove };
