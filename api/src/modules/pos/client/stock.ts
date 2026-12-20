import { coreAnswered, passCoreError } from '@erxes/plugin-sdk';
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
  briefly,
  exact,
  goodsOf,
  markStockMoved,
  nextVersion,
  ORDER_DOC,
  outLines,
  queueStockJob,
  sendOrderStock,
  sendStockQuietly,
  sumGoods,
} from '../stock.ts';
import { atPlace, type Place, posPlace, waitingRefusal } from '../places.ts';
import type { PosRef } from './config.ts';
import type { PosStockTake } from './schemas.ts';

// What the till asks of stock. A POS reads core's stock at its branch and department pair,
// unless its Erkhet settings name a stock account and location (`countsInErkhet`): then Erkhet's,
// as before. Core's number for the till is what it can sell: on hand less what other documents
// reserved and what sits in expired or held lots, in the product's base unit, fractions kept.

/**
 * What core can sell of each product in the place: on hand less reserved, expired and held; a
 * product the place has none of is 0.
 */
const availableIn = async (orgId: string, place: Place, productIds: string[]) => {
  const pages = await Promise.all(
    pagesOf(productIds).map((ids) =>
      core
        .forOrg(orgId)
        .productInventories.list({ productIds: ids.join(','), ...atPlace(place) })
        .catch(passCoreError('stock')),
    ),
  );

  return new Map(
    pages
      .flatMap((page) => page.data)
      .map((row) => [
        row.productId,
        exact((row.remainder ?? 0) - (row.soonOut ?? 0) - row.expired - row.held),
      ]),
  );
};

/** The POS's place for its stock; refused while it waits for one of its own. */
const placeFor = async (ref: PosRef) => {
  const found = await withOrg(ref.orgId, (tx) => posPlace(tx, ref.posId));

  if (!found) throw new ORPCError('NOT_FOUND', { message: 'The POS is gone' });

  if (found.waits) throw waitingRefusal(found.name);

  return found.place;
};

/** The till's stock of the products: core's goods at the POS's place, or Erkhet's. */
export const tillRemainders = async (ref: PosRef, productIds: string[]) => {
  const erkhet = await withOrg(ref.orgId, (tx) => countsInErkhet(tx, ref.posId));

  if (erkhet) return erkhetRemainders(ref.orgId, { productIds, posId: ref.posId });

  const at = await placeFor(ref);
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
        movedAt: posOrders.stockMovedAt,
        branchId: posOrders.stockBranchId,
        departmentId: posOrders.stockDepartmentId,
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
 * What the place can't give of the wanted goods, without taking them: every product short by what
 * is for sale, else the one core named when it refused.
 */
const shortIn = async (
  orgId: string,
  place: Place,
  wanted: Map<string, number>,
  named?: z.infer<typeof Shortage>,
) => {
  const available = await availableIn(orgId, place, [...wanted.keys()]);

  const short = [...wanted].flatMap(([productId, quantity]) => {
    const remainder = available.get(productId) ?? 0;

    return remainder < quantity ? [{ productId, remainder }] : [];
  });

  return { short: short.length || !named ? short : [named] };
};

/** How often a take that lost to a newer send of its document tries again, newer still. */
const STALE_TRIES = 3;

/**
 * Core takes the lines with `requireStock`. They are what the till closes now, its latest: a
 * newer send that raced them in (`stale`) is replaced by them at a newer version.
 */
const sendTake = async (
  orgId: string,
  orderId: string,
  lines: ReturnType<typeof outLines>,
  tries = 1,
): Promise<void> => {
  const answer = await core.forOrg(orgId).stockMoves.replace(
    {
      docType: ORDER_DOC,
      docId: orderId,
      version: await nextVersion(),
      requireStock: true,
      lines,
    },
    briefly(true),
  );

  if (answer.result === 'stale' && tries < STALE_TRIES) {
    await sendTake(orgId, orderId, lines, tries + 1);
  }
};

/** Core was not reached in time: the 503 `passCoreError` makes of no answer, a timeout or a 5xx. */
const unanswered = (error: unknown) => error instanceof ORPCError && !coreAnswered(error);

/** Core's refusal of a take as the till should show it. */
const takeRefusal = (error: unknown) => {
  if (
    error instanceof ORPCError &&
    (error.code === 'EMPTY_STOCK_PLACE' || error.code === 'INVALID_STOCK_PLACE')
  ) {
    return new ORPCError('BAD_REQUEST', {
      message:
        'erxes can’t keep goods at this POS’s place: give it a branch or department of its own in its erxes settings',
    });
  }

  return passCoreError('stock')(error);
};

/**
 * Core takes the checked goods with `requireStock`, then the order notes its goods are core's
 * and sends its whole document. If that save fails, core gets the document as saved again, which
 * gives the goods back. Short, it names every product short by what is for sale; an order taken
 * before holds some already, so core's own answer names what it can still take.
 */
const takeInCore = async (
  orgId: string,
  orderId: string,
  {
    place,
    wanted,
    takenBefore,
  }: { place: Place; wanted: Map<string, number>; takenBefore: boolean },
) => {
  try {
    await sendTake(orgId, orderId, outLines(place, wanted));
  } catch (error) {
    const short = shortageOf(error);

    if (!short) throw takeRefusal(error);

    return takenBefore ? { short: [short] } : shortIn(orgId, place, wanted, short);
  }

  try {
    await withOrg(orgId, (tx) => markStockMoved(tx, orgId, orderId, place));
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

/**
 * The till is about to close the order, which erxes has as pushed: when its POS checks stock in
 * core, core takes the order's goods (all or nothing, never the last one twice), or answers what is
 * short. A POS that doesn't keep stock in core only compares. A paid order, a POS that checks
 * nothing or reads Erkhet's stock has nothing to take here. Core gets a short while to answer; past
 * it, or out of reach, the till closes the order and its job sends the goods later.
 */
export const takeTillStock = async (ref: PosRef, { id }: z.infer<typeof PosStockTake>) => {
  const { order, settings, lines, erkhet } = await planOf(ref, id);

  if (!order) {
    throw new ORPCError('NOT_FOUND', { message: `Order ${id} is not in erxes yet: push it first` });
  }

  if (order.paidAt || !settings?.check || erkhet) return { short: [] };

  // Taken before, its goods stay where they were taken; else at the POS's place now, which one
  // waiting for its place can't check.
  const place = order.movedAt
    ? { branchId: order.branchId, departmentId: order.departmentId }
    : await placeFor(ref);

  try {
    const wanted = await checkedOf(ref.orgId, lines, settings.excluded);

    if (!wanted.size) return { short: [] };

    return settings.keep
      ? await takeInCore(ref.orgId, order.id, {
          place,
          wanted,
          takenBefore: Boolean(order.movedAt),
        })
      : await shortIn(ref.orgId, place, wanted);
  } catch (error) {
    if (!unanswered(error)) throw error;

    // A customer waits at the till: it sells on. A POS that keeps stock in core notes the
    // order's goods are core's all the same, and the order's job sends them, below 0 if it must.
    logger.warn(
      { err: error, orgId: ref.orgId, orderId: order.id },
      'core did not answer; the till sells on',
    );

    if (settings.keep)
      await withOrg(ref.orgId, (tx) => markStockMoved(tx, ref.orgId, order.id, place));

    return { short: [] };
  }
};
