import { randomUUID } from 'node:crypto';
import { ORPCError } from '@orpc/server';
import { and, desc, eq, gt, isNotNull, lte, ne, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '#/db/client.ts';
import { covers, orders } from '#/db/schema.ts';
import { tillProcedure } from '#/orders/orders.ts';
import type { Till } from '#/orders/save.ts';
import { CoverInput } from './shapes.ts';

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

const list = tillProcedure
  .input(
    z.object({ page: z.int().min(1).default(1), perPage: z.int().min(1).max(100).default(20) }),
  )
  .handler(({ context: { till }, input }) =>
    db
      .select()
      .from(covers)
      .where(
        and(
          eq(covers.posId, till.posId),
          isAdmin(till) ? undefined : eq(covers.userId, till.userId),
        ),
      )
      .orderBy(desc(covers.endAt))
      .limit(input.perPage)
      .offset((input.page - 1) * input.perPage),
  );

const detail = tillProcedure
  .input(CoverId)
  .handler(({ context: { till }, input }) => coverOf(till, input.id));

/**
 * What the cashier's paid orders took by payment type since their last cash-up, up to `endAt`:
 * the amounts a new cash-up counts against.
 */
const amounts = tillProcedure
  .input(z.object({ id: z.string().optional(), endAt: z.coerce.date() }))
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
      .select({ cash: orders.cashAmount, mobile: orders.mobileAmount, other: orders.paidAmounts })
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

    return {
      beginAt: last?.endAt ?? null,
      endAt: input.endAt,
      amounts: [...byType].map(([paidType, amount]) => ({ paidType, amount })),
    };
  });

/** Saves a cash-up: new without `id`, the same unconfirmed one again with it. */
const save = tillProcedure.input(CoverInput).handler(async ({ context: { till }, input }) => {
  const now = new Date();

  const fields = {
    beginAt: input.beginAt,
    endAt: input.endAt,
    description: input.description ?? null,
    details: input.details,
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
const confirm = tillProcedure.input(CoverId).handler(async ({ context: { till }, input }) => {
  await editable(till, input.id);
  await db
    .update(covers)
    .set({ status: 'confirm', syncState: 'pending', syncError: null, updatedAt: new Date() })
    .where(eq(covers.id, input.id));

  return coverOf(till, input.id);
});

const remove = tillProcedure.input(CoverId).handler(async ({ context: { till }, input }) => {
  await editable(till, input.id);
  await db.delete(covers).where(eq(covers.id, input.id));

  return { id: input.id };
});

export const coverProcedures = { list, detail, amounts, save, confirm, remove };
