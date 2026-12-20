import { ORPCError } from '@orpc/server';

// Core's stock ledger in memory, for `fake-stock.ts`: each organisation's documents and other
// apps' stock, every balance their sum, and the rules core checks a document against.

export interface Line {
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

export interface Stock {
  docs: Map<string, Doc>;
  base: Map<string, Base>;
  down: boolean;
  /** How long core takes to answer a replace, in ms; 0 answers at once. */
  slowMs: number;
  /** Every replace sales sent, in order, with its result. */
  sent: { docType: string; docId: string; version: number; result: string }[];
  /** Lines of another send of the next document core gets, which lands first one version higher. */
  races: Line[][];
  /** A refusal core gives every replace until cleared, as for a place or serial it won't take. */
  refusal: string | null;
}

const stocks = new Map<string, Stock>();

export const stockOf = (orgId: string) => {
  const found: Stock = stocks.get(orgId) ?? {
    docs: new Map(),
    base: new Map(),
    down: false,
    slowMs: 0,
    sent: [],
    races: [],
    refusal: null,
  };

  stocks.set(orgId, found);

  return found;
};

/** A place: a branch and a department, none for either. */
export interface FakePlace {
  branchId?: string | null;
  departmentId?: string | null;
}

export const spotKey = (productId: string, place: FakePlace) =>
  [productId, place.branchId ?? '', place.departmentId ?? ''].join('|');

export const spotOf = (line: Line) => spotKey(line.productId, line);

/** Core keeps 6 decimal places. */
const exact = (count: number) => Math.round(count * 1_000_000) / 1_000_000;

/** What a spot holds, what documents reserved there, and what is expired or held. */
export const balanceAt = (stock: Stock, key: string) => {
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
export const checkTaken = (stock: Stock, old: Line[], lines: Line[]) => {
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
export const checkEmptyPlace = (stock: Stock, old: Line[], lines: Line[]) => {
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

export const rowOf = (stock: Stock, key: string) => {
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

export const assertUp = (stock: Stock) => {
  if (stock.down) throw new ORPCError('SERVICE_UNAVAILABLE', { status: 503 });
};
