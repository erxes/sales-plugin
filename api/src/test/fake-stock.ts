import { ORPCError } from '@orpc/server';

// Core's stock in memory, per organisation, as `stockMoves.replace` and
// `productInventories.list` answer it: one document per docType and docId, replaced whole at a
// higher version; `requireStock` refusing what is not for sale (on hand less what others reserved,
// expired and held); goods coming to the empty place refused while a named place holds some.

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

/** Other apps' stock at a spot: on hand, and how much of it sits in expired or held lots. */
interface Base {
  remainder: number;
  expired: number;
  held: number;
}

interface Stock {
  docs: Map<string, Doc>;
  base: Map<string, Base>;
  down: boolean;
  /** Every replace sales sent, in order, with its result. */
  sent: { docType: string; docId: string; version: number; result: string }[];
}

const stocks = new Map<string, Stock>();

const stockOf = (orgId: string) => {
  const found: Stock = stocks.get(orgId) ?? {
    docs: new Map(),
    base: new Map(),
    down: false,
    sent: [],
  };

  stocks.set(orgId, found);

  return found;
};

/** A place: a branch and a department, none for either. */
export interface FakePlace {
  branchId?: string | null;
  departmentId?: string | null;
}

const spotKey = (productId: string, place: FakePlace) =>
  [productId, place.branchId ?? '', place.departmentId ?? ''].join('|');

const spotOf = (line: Line) => spotKey(line.productId, line);

/** Core keeps 6 decimal places. */
const exact = (count: number) => Math.round(count * 1_000_000) / 1_000_000;

/** What a spot holds, what documents reserved there, and what is expired or held. */
const balanceAt = (stock: Stock, key: string) => {
  const base = stock.base.get(key);
  let remainder = base?.remainder ?? 0;
  let soonOut = 0;

  for (const doc of stock.docs.values()) {
    for (const line of doc.lines) {
      if (spotOf(line) !== key) continue;

      remainder += line.count ?? 0;
      soonOut += line.soonOut ?? 0;
    }
  }

  return {
    remainder: exact(remainder),
    soonOut: exact(soonOut),
    expired: base?.expired ?? 0,
    held: base?.held ?? 0,
  };
};

/** What is for sale at a spot. */
const freeAt = (stock: Stock, key: string) => {
  const balance = balanceAt(stock, key);

  return exact(balance.remainder - balance.soonOut - balance.expired - balance.held);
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
    const free = freeAt(stock, key);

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
          remainder: exact(free - diff),
        },
      });
    }
  }
};

const atEmpty = (line: Line) => !line.branchId && !line.departmentId;

/** Each product's count at the empty place in the lines. */
const emptyCounts = (lines: Line[]) => {
  const counts = new Map<string, number>();

  for (const line of lines.filter(atEmpty))
    counts.set(line.productId, (counts.get(line.productId) ?? 0) + (line.count ?? 0));

  return counts;
};

/**
 * 409 EMPTY_STOCK_PLACE: the document brings goods to the place with no branch and no department
 * (a product's count there grows) while a named place holds some.
 */
const checkEmptyPlace = (stock: Stock, old: Line[], lines: Line[]) => {
  const before = emptyCounts(old);
  const after = emptyCounts(lines);

  const products = new Set([...before.keys(), ...after.keys()]);
  const adds = [...products].some((id) => (after.get(id) ?? 0) > (before.get(id) ?? 0));

  if (!adds) return;

  const keys = new Set([
    ...stock.base.keys(),
    ...[...stock.docs.values()].flatMap((doc) => doc.lines.map(spotOf)),
  ]);

  const holding = [...keys].some(
    (key) => !key.endsWith('||') && balanceAt(stock, key).remainder > 0,
  );

  if (holding) {
    throw new ORPCError('EMPTY_STOCK_PLACE', {
      status: 409,
      message: 'This organisation keeps stock at branches or departments; name one',
    });
  }
};

const rowOf = (stock: Stock, key: string) => {
  const [productId = '', branchId = '', departmentId = ''] = key.split('|');

  return {
    productId,
    branchId: branchId || null,
    departmentId: departmentId || null,
    ...balanceAt(stock, key),
    cost: 0,
    soonIn: 0,
    updatedAt: new Date().toISOString(),
  };
};

const assertUp = (stock: Stock) => {
  if (stock.down) throw new ORPCError('SERVICE_UNAVAILABLE', { status: 503 });
};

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

const replace = (stock: Stock, known: (productId: string) => boolean) => async (input: Replace) => {
  assertUp(stock);

  if (input.lines.some((line) => !known(line.productId))) {
    throw new ORPCError('INVALID_PRODUCT', { status: 400, message: 'Unknown product' });
  }

  const key = `${input.docType}|${input.docId}`;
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
