import { ORPCError } from '@orpc/server';
import {
  assertUp,
  balanceAt,
  checkEmptyPlace,
  checkTaken,
  type FakePlace,
  type Line,
  rowOf,
  spotKey,
  spotOf,
  type Stock,
  stockOf,
} from './fake-stock-ledger.ts';

// Core's stock in memory, per organisation, as `stockMoves.replace` and
// `productInventories.list` answer it: one document per docType and docId, replaced whole at a
// higher version; `requireStock` refusing what is not for sale (on hand less what others reserved,
// expired and held); goods coming to the empty place refused while a named place holds some.

/** `_` names no branch (or no department), as core reads it; left out, any. */
const atId = (value: string, wanted: string | undefined) =>
  wanted === undefined || (wanted === '_' ? value === '' : value === wanted);

interface Replace {
  docType: string;
  docId: string;
  version: number;
  requireStock?: boolean;
  lines: Line[];
}

/** Waits `ms`, as a slow core does; the caller's `signal` gives up first. */
const lag = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (!ms) {
      resolve();

      return;
    }

    const timer = setTimeout(resolve, ms);

    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason instanceof Error ? signal.reason : new Error('aborted'));
    });
  });

const replace =
  (stock: Stock, known: (productId: string) => boolean) =>
  async (input: Replace, options: { signal?: AbortSignal } = {}) => {
    assertUp(stock);
    await lag(stock.slowMs, options.signal);

    if (stock.refusal) throw new ORPCError(stock.refusal, { status: 409 });

    if (input.lines.some((line) => !known(line.productId))) {
      throw new ORPCError('INVALID_PRODUCT', { status: 400, message: 'Unknown product' });
    }

    const key = `${input.docType}|${input.docId}`;
    const race = stock.races.shift();

    if (race) stock.docs.set(key, { version: input.version + 1, lines: race });

    const old = stock.docs.get(key);

    const answer = (result: string, lines: Line[]) => {
      stock.sent.push({ ...input, result });

      return {
        result,
        data: [...new Set(lines.map(spotOf))].map((spot) => rowOf(stock, spot)),
        moves: [],
      };
    };

    if (old && old.version >= input.version) {
      return answer(old.version === input.version ? 'unchanged' : 'stale', old.lines);
    }

    checkEmptyPlace(stock, old?.lines ?? [], input.lines);
    stock.docs.set(key, { version: input.version, lines: input.lines });

    try {
      if (input.requireStock) checkTaken(stock, old?.lines ?? [], input.lines);
    } catch (error) {
      if (old) stock.docs.set(key, old);
      else stock.docs.delete(key);

      throw error;
    }

    return answer('applied', [...(old?.lines ?? []), ...input.lines]);
  };

/** `core.forOrg(orgId).stockMoves` and `.productInventories`; `known` says core has the product. */
export const fakeStock = (orgId: string, known: (productId: string) => boolean) => {
  const stock = stockOf(orgId);

  return {
    stockMoves: { replace: replace(stock, known) },
    productInventories: {
      list: async (input: { productIds: string; branchId?: string; departmentId?: string }) => {
        assertUp(stock);

        const ids = new Set(input.productIds.split(','));

        const keys = new Set([
          ...stock.base.keys(),
          ...[...stock.docs.values()].flatMap((doc) => doc.lines.map(spotOf)),
        ]);

        return {
          data: [...keys]
            .map((key) => rowOf(stock, key))
            .filter(
              (row) =>
                ids.has(row.productId) &&
                atId(row.branchId ?? '', input.branchId) &&
                atId(row.departmentId ?? '', input.departmentId),
            ),
        };
      },
    },
  };
};

/**
 * Puts stock of a product at a place, as a receipt in another app would: `expired` and `held` of
 * it sit in lots past their day or on hold.
 */
export const setCoreStock = (
  orgId: string,
  productId: string,
  place: FakePlace,
  remainder: number,
  lots: { expired?: number; held?: number } = {},
) => {
  stockOf(orgId).base.set(spotKey(productId, place), {
    remainder,
    expired: lots.expired ?? 0,
    held: lots.held ?? 0,
  });
};

/** Core's balance of a product at a place: what is on hand. */
export const coreStock = (orgId: string, productId: string, place: FakePlace = {}) =>
  balanceAt(stockOf(orgId), spotKey(productId, place)).remainder;

/** The document as core has it, or undefined when core has none. */
export const coreStockDoc = (orgId: string, docType: string, docId: string) =>
  stockOf(orgId).docs.get(`${docType}|${docId}`);

/** Every replace sales sent core for the organisation, in order. */
export const stockSent = (orgId: string) => stockOf(orgId).sent;

/** Core's stock stops answering (true) or answers again (false). */
export const setStockDown = (orgId: string, down: boolean) => {
  stockOf(orgId).down = down;
};

/**
 * Another send of the next document core gets lands first, one version higher, with `lines`: an
 * old send arriving late, or a newer one racing it.
 */
export const raceNextSend = (orgId: string, lines: Line[]) => {
  stockOf(orgId).races.push(lines);
};

/** Core refuses every document with `code` (one no retry changes), or takes them again (null). */
export const setStockRefusal = (orgId: string, code: string | null) => {
  stockOf(orgId).refusal = code;
};

/** Core takes `ms` to answer each stock document (0: at once again). */
export const setStockSlow = (orgId: string, ms: number) => {
  stockOf(orgId).slowMs = ms;
};
