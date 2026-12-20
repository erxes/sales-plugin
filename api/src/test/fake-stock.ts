import { ORPCError } from '@orpc/server';

// Core's stock in memory, per organisation, as `stockMoves.replace` and
// `productInventories.remainders` answer it: one document per docType and docId, replaced whole
// at a higher version, refused with `requireStock` when it takes more than is available.

interface Line {
  productId: string;
  branchId?: string;
  departmentId?: string;
  count?: number;
  soonOut?: number;
}

interface Doc {
  version: number;
  lines: Line[];
}

interface Stock {
  docs: Map<string, Doc>;
  /** Stock other plugins put there (a count, a receipt in accounting), by spot. */
  base: Map<string, number>;
  down: boolean;
  /** Every replace sales sent, in order, with its result. */
  sent: { docType: string; docId: string; version: number; result: string }[];
}

const stocks = new Map<string, Stock>();

const stockOf = (orgId: string) => {
  let stock = stocks.get(orgId);

  if (!stock) {
    stock = { docs: new Map(), base: new Map(), down: false, sent: [] };
    stocks.set(orgId, stock);
  }

  return stock;
};

const spotKey = (productId: string, branchId?: string | null, departmentId?: string | null) =>
  [productId, branchId ?? '', departmentId ?? ''].join('|');

const spotOf = (line: Line) => spotKey(line.productId, line.branchId, line.departmentId);

/** What a spot holds and what documents reserved there. */
const balanceAt = (stock: Stock, key: string) => {
  let remainder = stock.base.get(key) ?? 0;
  let soonOut = 0;

  for (const doc of stock.docs.values()) {
    for (const line of doc.lines) {
      if (spotOf(line) !== key) continue;

      remainder += line.count ?? 0;
      soonOut += line.soonOut ?? 0;
    }
  }

  return { remainder, soonOut };
};

/** The document's net take at each spot. */
const takes = (lines: Line[]) => {
  const sums = new Map<string, { line: Line; takes: number }>();

  for (const line of lines) {
    const sum = sums.get(spotOf(line));

    sums.set(spotOf(line), {
      line,
      takes: (sum?.takes ?? 0) + (line.count ?? 0) - (line.soonOut ?? 0),
    });
  }

  return sums;
};

/** Refuses the document, as core does, when a spot it takes more from ends below what is free. */
const checkTaken = (stock: Stock, old: Line[], lines: Line[]) => {
  const before = takes(old);

  for (const [key, { line, takes: now }] of takes(lines)) {
    const diff = now - (before.get(key)?.takes ?? 0);
    const after = balanceAt(stock, key);
    const free = after.remainder - after.soonOut;

    if (diff < 0 && free < 0) {
      throw new ORPCError('INSUFFICIENT_STOCK', {
        status: 409,
        message: 'Not enough in stock',
        data: {
          productId: line.productId,
          branchId: line.branchId ?? null,
          departmentId: line.departmentId ?? null,
          locationId: null,
          lotId: null,
          remainder: free - diff,
        },
      });
    }
  }
};

const rowOf = (stock: Stock, line: Line) => ({
  productId: line.productId,
  branchId: line.branchId ?? null,
  departmentId: line.departmentId ?? null,
  ...balanceAt(stock, spotOf(line)),
  cost: 0,
  soonIn: 0,
  updatedAt: new Date().toISOString(),
});

const assertUp = (stock: Stock) => {
  if (stock.down) throw new ORPCError('SERVICE_UNAVAILABLE', { status: 503 });
};

/** `core.forOrg(orgId).stockMoves` and `.productInventories`; `known` says core has the product. */
export const fakeStock = (orgId: string, known: (productId: string) => boolean) => {
  const stock = stockOf(orgId);

  return {
    stockMoves: {
      replace: async (input: {
        docType: string;
        docId: string;
        version: number;
        requireStock?: boolean;
        lines: Line[];
      }) => {
        assertUp(stock);

        if (input.lines.some((line) => !known(line.productId))) {
          throw new ORPCError('INVALID_PRODUCT', { status: 400, message: 'Unknown product' });
        }

        const key = `${input.docType}|${input.docId}`;
        const old = stock.docs.get(key);

        const answer = (result: string, lines: Line[]) => {
          stock.sent.push({ ...input, result });

          return { result, data: lines.map((line) => rowOf(stock, line)), moves: [] };
        };

        if (old && old.version >= input.version) {
          return answer(old.version === input.version ? 'unchanged' : 'stale', old.lines);
        }

        stock.docs.set(key, { version: input.version, lines: input.lines });

        try {
          if (input.requireStock) checkTaken(stock, old?.lines ?? [], input.lines);
        } catch (error) {
          if (old) stock.docs.set(key, old);
          else stock.docs.delete(key);

          throw error;
        }

        return answer('applied', [...(old?.lines ?? []), ...input.lines]);
      },
    },
    productInventories: {
      remainders: async (input: { ids: string; branchId?: string; departmentId?: string }) => {
        assertUp(stock);

        return {
          data: input.ids.split(',').map((productId) => {
            const key = spotKey(productId, input.branchId, input.departmentId);

            const held =
              stock.base.has(key) ||
              [...stock.docs.values()].some((doc) =>
                doc.lines.some((line) => spotOf(line) === key),
              );

            const balance = balanceAt(stock, key);

            return held
              ? { productId, ...balance, cost: 0, soonIn: 0 }
              : { productId, remainder: null, cost: null, soonIn: null, soonOut: null };
          }),
        };
      },
    },
  };
};

/** Puts stock of a product in a place, as a count in another plugin would. */
export const setCoreStock = (
  orgId: string,
  productId: string,
  branchId: string,
  remainder: number,
  departmentId: string | null = null,
) => {
  stockOf(orgId).base.set(spotKey(productId, branchId, departmentId), remainder);
};

/** Core's balance of a product in a place: what is on hand, and what documents reserved. */
export const coreStock = (
  orgId: string,
  productId: string,
  branchId: string,
  departmentId: string | null = null,
) => balanceAt(stockOf(orgId), spotKey(productId, branchId, departmentId)).remainder;

/** The document as core has it, or undefined when core has none. */
export const coreStockDoc = (orgId: string, docType: string, docId: string) =>
  stockOf(orgId).docs.get(`${docType}|${docId}`);

/** Every replace sales sent core for the organisation, in order. */
export const stockSent = (orgId: string) => stockOf(orgId).sent;

/** Core's stock stops answering (true) or answers again (false). */
export const setStockDown = (orgId: string, down: boolean) => {
  stockOf(orgId).down = down;
};
