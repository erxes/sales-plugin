import { passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { core } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { pos, posOrderLines, posOrders } from '#/db/schema/pos.ts';
import { logger } from '#/logger.ts';
import { categoryTree, pagesOf } from '#/modules/deals/catalog.ts';
import { countsInErkhet } from '#/modules/erkhet/config.ts';
import { remainders as erkhetRemainders } from '#/modules/erkhet/stock.ts';
import {
  goodsOf,
  markStockMoved,
  nextVersion,
  ORDER_DOC,
  outLines,
  type Place,
  queueStockJob,
  sendOrderStock,
  sendStockQuietly,
  sumGoods,
} from '../stock.ts';
import type { PosRef } from './config.ts';
import type { PosStockTake } from './schemas.ts';

// What the till asks of stock. A POS reads core's stock at its branch and department, unless its
// Erkhet settings name a stock account and location (`countsInErkhet`): then Erkhet's, as before.
// Core's number for the till is what it can sell: on hand less what other documents reserved.

const noBranch = () =>
  new ORPCError('BAD_REQUEST', {
    message: 'Pick the POS’s branch in its erxes settings: erxes keeps stock by branch',
  });

const placeOf = (row: { branchId: string | null; departmentId: string | null }): Place => {
  if (!row.branchId) throw noBranch();

  return { branchId: row.branchId, departmentId: row.departmentId };
};

/** What core can sell of each product in the place: on hand less reserved; none held is 0. */
const availableIn = async (orgId: string, place: Place, productIds: string[]) => {
  const pages = await Promise.all(
    pagesOf(productIds).map((ids) =>
      core
        .forOrg(orgId)
        .productInventories.remainders({
          ids: ids.join(','),
          branchId: place.branchId,
          ...(place.departmentId ? { departmentId: place.departmentId } : {}),
        })
        .catch(passCoreError('stock')),
    ),
  );

  return new Map(
    pages
      .flatMap((page) => page.data)
      .map((row) => [row.productId, (row.remainder ?? 0) - (row.soonOut ?? 0)]),
  );
};

/** The till's stock of the products: core's goods at the POS's place, or Erkhet's. */
export const tillRemainders = async (ref: PosRef, productIds: string[]) => {
  const { place, erkhet } = await withOrg(ref.orgId, async (tx) => {
    const [row] = await tx
      .select({ branchId: pos.branchId, departmentId: pos.departmentId })
      .from(pos)
      .where(eq(pos.id, ref.posId));

    return { place: row, erkhet: await countsInErkhet(tx, ref.posId) };
  });

  if (erkhet) return erkhetRemainders(ref.orgId, { productIds, posId: ref.posId });

  const at = placeOf(place ?? { branchId: null, departmentId: null });
  const goods = [...(await goodsOf(ref.orgId, productIds)).keys()];

  const available = goods.length
    ? await availableIn(ref.orgId, at, goods)
    : new Map<string, number>();

  return goods.map((productId) => ({
    productId,
    remainder: available.get(productId) ?? 0,
    remainders: [],
  }));
};

/** The order the till asks about, its POS's stock settings, and its lines. */
const planOf = (ref: PosRef, clientId: string) =>
  withOrg(ref.orgId, async (tx) => {
    const [order] = await tx
      .select({
        id: posOrders.id,
        number: posOrders.number,
        paidAt: posOrders.paidAt,
        branchId: posOrders.branchId,
        departmentId: posOrders.departmentId,
      })
      .from(posOrders)
      .where(and(eq(posOrders.posId, ref.posId), eq(posOrders.clientId, clientId)));

    const [settings] = await tx
      .select({
        check: pos.checkRemainder,
        keep: pos.saveRemainder,
        excluded: pos.checkExcludeCategoryIds,
      })
      .from(pos)
      .where(eq(pos.id, ref.posId));

    const lines = order
      ? await tx
          .select({ productId: posOrderLines.productId, quantity: posOrderLines.quantity })
          .from(posOrderLines)
          .where(eq(posOrderLines.orderId, order.id))
      : [];

    return { order, settings, lines, erkhet: await countsInErkhet(tx, ref.posId) };
  });

/** The quantities the POS checks: goods, except the categories it sells without stock. */
const checkedOf = async (
  orgId: string,
  lines: { productId: string; quantity: number }[],
  excluded: string[],
) => {
  const goods = await goodsOf(
    orgId,
    lines.map((line) => line.productId),
  );

  const skipped = new Set(excluded);
  const pathOf = skipped.size ? await categoryTree(orgId) : () => [];

  return sumGoods(lines, (productId) => {
    const product = goods.get(productId);

    return Boolean(product && !pathOf(product.categoryId).some((id) => skipped.has(id)));
  });
};

const Shortage = z.object({ productId: z.string(), remainder: z.number() });

/** Core's refusal of a take that would sell more than is free: the product and what was. */
const shortageOf = (error: unknown) =>
  error instanceof ORPCError && error.code === 'INSUFFICIENT_STOCK'
    ? Shortage.safeParse(error.data).data
    : undefined;

/**
 * Core takes the checked goods with `requireStock`, then the order notes its goods are core's
 * and sends its whole document. If that save fails, core gets the document as saved again, which
 * gives the goods back.
 */
const takeInCore = async (
  orgId: string,
  orderId: string,
  place: Place,
  wanted: Map<string, number>,
) => {
  try {
    await core.forOrg(orgId).stockMoves.replace({
      docType: ORDER_DOC,
      docId: orderId,
      version: await nextVersion(),
      requireStock: true,
      lines: outLines(place, wanted),
    });
  } catch (error) {
    const short = shortageOf(error);

    if (short) return { short: [short] };

    return passCoreError('stock')(error);
  }

  try {
    await withOrg(orgId, (tx) => markStockMoved(tx, orgId, orderId));
  } catch (error) {
    await sendOrderStock(orgId, orderId).catch(async (restoring: unknown) => {
      logger.warn(
        { err: restoring, orgId, orderId },
        'POS order stock not given back; its job does',
      );
      await withOrg(orgId, (tx) => queueStockJob(tx, orgId, orderId));
    });

    throw error;
  }

  await sendStockQuietly(orgId, orderId);

  return { short: [] };
};

/** What the place can't give of the wanted goods, without taking them. */
const shortIn = async (orgId: string, place: Place, wanted: Map<string, number>) => {
  const available = await availableIn(orgId, place, [...wanted.keys()]);

  return {
    short: [...wanted].flatMap(([productId, quantity]) => {
      const remainder = available.get(productId) ?? 0;

      return remainder < quantity ? [{ productId, remainder }] : [];
    }),
  };
};

/**
 * The till is about to close the order, which erxes has as pushed: when its POS checks stock in
 * core, core takes the order's goods (all or nothing, never the last one twice), or answers what is
 * short. A POS that doesn't keep stock in core only compares. A paid order, a POS that checks
 * nothing or reads Erkhet's stock has nothing to take here.
 */
export const takeTillStock = async (ref: PosRef, { id }: z.infer<typeof PosStockTake>) => {
  const { order, settings, lines, erkhet } = await planOf(ref, id);

  if (!order) {
    throw new ORPCError('NOT_FOUND', { message: `Order ${id} is not in erxes yet: push it first` });
  }

  if (order.paidAt || !settings?.check || erkhet) return { short: [] };

  const place = placeOf(order);
  const wanted = await checkedOf(ref.orgId, lines, settings.excluded);

  if (!wanted.size) return { short: [] };

  return settings.keep
    ? takeInCore(ref.orgId, order.id, place, wanted)
    : shortIn(ref.orgId, place, wanted);
};
