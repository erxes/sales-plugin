import { PluginCallError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { z } from 'zod';
import { core } from '#/core.ts';
import { ECOMMERCE } from '#/ecommerce-manifest.ts';
import { logger } from '#/logger.ts';

// The eCommerce plugin's stock, the master the shop till sells from: per core branch, the store
// that picked it. Sales reads and moves it through core's plugin calls (the manifest's
// `pluginReads`), as eCommerce's oRPC procedures at `<its api.url>/rpc/stock/*`.

/** Core's refusals that mean this organisation has no eCommerce stock for sales to use. */
const UNAVAILABLE = new Set(['PLUGIN_NOT_INSTALLED', 'READ_NOT_APPROVED', 'NOT_IN_PLAN']);

const StoreStock = z.object({
  storeId: z.string().nullable(),
  storeName: z.string().nullable(),
  stock: z.array(z.object({ productId: z.string(), stock: z.number() })),
});

const Moved = z.object({
  storeId: z.string().nullable(),
  applied: z.boolean(),
  lines: z.array(
    z.object({ productId: z.string(), change: z.number(), balance: z.number(), short: z.number() }),
  ),
});

/** What `stock.channelMove` takes: a till's sale or return at a branch. */
export interface ChannelMove {
  branchId: string;
  kind: 'sold' | 'returned';
  referenceId: string;
  referenceLabel: string;
  lines: { productId: string; quantity: number }[];
}

/**
 * Calls one of eCommerce's stock procedures. Null when eCommerce can't be used here: not
 * installed, not in the plan, or the owner hasn't approved the read (403 from eCommerce too).
 * Throws BAD_GATEWAY when eCommerce refuses the call otherwise, SERVICE_UNAVAILABLE when it is
 * unreachable or failing.
 */
const callStock = async <T>(
  orgId: string,
  procedure: 'forBranch' | 'channelMove',
  input: unknown,
  output: z.ZodType<T>,
): Promise<T | null> => {
  const response = await core
    .fetchPlugin(orgId, ECOMMERCE, `/rpc/stock/${procedure}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ json: input }),
    })
    .catch((error: unknown) => {
      if (error instanceof PluginCallError && UNAVAILABLE.has(error.code)) return null;

      throw new ORPCError('SERVICE_UNAVAILABLE', {
        message: 'The online store did not answer: try again',
        cause: error,
      });
    });

  if (!response) return null;

  if (response.status === 403) {
    await response.body?.cancel();

    return null;
  }

  if (!response.ok) {
    const text = await response.text();

    logger.warn({ orgId, procedure, status: response.status, body: text }, 'eCommerce refused');

    throw new ORPCError(response.status < 500 ? 'BAD_GATEWAY' : 'SERVICE_UNAVAILABLE', {
      message: `The online store answered ${response.status}`,
    });
  }

  // An oRPC answer: `{ json: <output> }`.
  const parsed = z.object({ json: output }).safeParse(await response.json());

  if (!parsed.success) {
    throw new ORPCError('BAD_GATEWAY', {
      message: 'The online store answered in a way sales does not understand',
    });
  }

  return parsed.data.json;
};

/** The stock of these products in the store at the branch; null when eCommerce isn't used. */
export const storeStockAt = (orgId: string, branchId: string, productIds: string[]) =>
  callStock(orgId, 'forBranch', { branchId, productIds }, StoreStock);

/** Takes a till's sale off, or puts its return back on, the store's stock at the branch. */
export const moveStoreStock = (orgId: string, move: ChannelMove) =>
  callStock(orgId, 'channelMove', move, Moved);
