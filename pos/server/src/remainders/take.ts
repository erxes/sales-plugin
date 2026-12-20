import { ORPCError } from '@orpc/server';
import { PosStockTaken } from '@sales/api/pos-client';
import { callSales } from '#/configs/cloud.ts';
import { db } from '#/db/client.ts';
import { remainders } from '#/db/schema.ts';
import { logger } from '#/logger.ts';
import { productsById } from '#/orders/catalog.ts';
import type { Till } from '#/orders/save.ts';
import { pushOrder } from '#/sync/push.ts';

/** Sales or the internet out of reach: the kept stock checked the order when it was saved. */
const outOfReach = (error: unknown) =>
  error instanceof ORPCError &&
  (error.code === 'SERVICE_UNAVAILABLE' || error.code === 'BAD_GATEWAY');

/** The kept stock learns what erxes said is left of the products it was short of. */
const keepShort = async (posId: string, short: { productId: string; remainder: number }[]) => {
  const fetchedAt = new Date();

  await Promise.all(
    short.map(({ productId, remainder }) =>
      db
        .insert(remainders)
        .values({ posId, productId, remainder, places: [], fetchedAt })
        .onConflictDoUpdate({
          target: [remainders.posId, remainders.productId],
          set: { remainder, places: [], fetchedAt },
        }),
    ),
  );
};

/**
 * Before the order closes on a POS that checks stock, erxes takes its goods in core: the order
 * goes to erxes first, then core takes what it sells, all or nothing, so two tills never sell
 * the last one twice. Short, it refuses with what is left, which the kept stock takes too. Out of
 * reach, or an order erxes refused, it closes as the kept stock allowed when it was saved.
 */
export const takeStock = async (till: Till, orderId: string) => {
  if (!till.config.pos.checkRemainder) return;

  const answer = await (async () => {
    const refused = await pushOrder(till.posId, till.token, orderId);

    if (refused) {
      logger.warn({ orderId, refused }, 'erxes refused the order, so the kept stock checked it');

      return null;
    }

    return callSales(
      till.token,
      '/stock/take',
      PosStockTaken,
      { id: orderId },
      {
        timeoutMs: 10_000,
      },
    );
  })().catch((error: unknown) => {
    if (!outOfReach(error)) throw error;

    logger.warn({ err: error, orderId }, 'erxes out of reach, so the kept stock checked the order');

    return null;
  });

  if (!answer?.short.length) return;

  await keepShort(till.posId, answer.short);

  const products = productsById(till.config);

  const names = answer.short.map(
    ({ productId, remainder }) =>
      `${products.get(productId)?.name ?? productId}: үлдэгдэл ${String(remainder)}`,
  );

  throw new ORPCError('BAD_REQUEST', {
    message: `Үлдэгдэл хүрэхгүй байна (${names.join(', ')})`,
  });
};
