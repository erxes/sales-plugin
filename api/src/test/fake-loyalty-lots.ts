import { randomUUID } from 'node:crypto';
import type { Entry, LoyaltyData } from './fake-loyalty.ts';

// Core's lots in memory (`apps/api/src/modules/loyalty/lots.ts`, `takebacks.ts`): the points
// behind a balance's positive `available`, each lot from the entry that added them, with when they
// expire. A decrease takes lots only down to zero (below is debt): the preferred entry's first,
// then the soonest to expire. An increase repays debt first, then adds a lot, or puts the points
// back on the lots its spend took, the last first. Points on a lot past its expiry count in no
// read; the next write on the balance expires them (`expireDue`).

export interface Lot {
  id: string;
  accountId: string;
  walletId: string;
  /** The entry whose points it holds. */
  entryId: string;
  remaining: number;
  /** When its points expire, in ms since the epoch; null: never. */
  expiresAt: number | null;
}

/** What an entry took off a lot, or put back on one, in centipoints. */
export interface LotMove {
  lotId: string;
  centi: number;
}

/** How an entry's lots follow its change: as core's `LotPolicy`. */
export interface LotPolicy {
  /** Take this entry's lots first: a reversal's earn. */
  prefer?: string;
  /** Take this lot alone: an expiry. */
  only?: string;
  /** Put the points back on these lots, the last first: a refund's spend. */
  restore?: LotMove[];
  /** The lots a merge moved itself: the entry only records them. */
  moved?: LotMove[];
}

interface BalanceRef {
  accountId: string;
  walletId: string;
}

const NEVER = Number.MAX_SAFE_INTEGER;

const ofBalance = (data: LoyaltyData, { accountId, walletId }: BalanceRef) =>
  data.lots.filter((lot) => lot.accountId === accountId && lot.walletId === walletId);

const lapsed = (lot: Lot) => (lot.expiresAt ?? NEVER) <= Date.now();

/** The balance's points past their expiry that no write expired yet: no read counts them. */
export const lapsedOf = (data: LoyaltyData, ref: BalanceRef) =>
  ofBalance(data, ref)
    .filter(lapsed)
    .reduce((sum, lot) => sum + lot.remaining, 0);

/** The balance's lots past their expiry that still hold points, the soonest first. */
export const dueLots = (data: LoyaltyData, ref: BalanceRef) =>
  ofBalance(data, ref)
    .filter((lot) => lot.remaining > 0 && lapsed(lot))
    .toSorted((a, b) => (a.expiresAt ?? NEVER) - (b.expiresAt ?? NEVER));

/** Takes `centi` off the balance's lots: `only` that one, else `prefer`'s, then the soonest. */
export const takeLots = (data: LoyaltyData, ref: BalanceRef, centi: number, policy: LotPolicy) => {
  const rank = (lot: Lot) => (lot.entryId === policy.prefer ? 0 : 1);
  let left = centi;

  return ofBalance(data, ref)
    .filter((lot) => lot.remaining > 0 && (!policy.only || lot.id === policy.only))
    .toSorted((a, b) => rank(a) - rank(b) || (a.expiresAt ?? NEVER) - (b.expiresAt ?? NEVER))
    .flatMap((lot) => {
      const part = Math.min(lot.remaining, left);

      left -= part;
      lot.remaining -= part;

      return part > 0 ? [{ lotId: lot.id, centi: part }] : [];
    });
};

/** Puts `centi` back on the moves' lots, the last first (core's `lastOf`). */
const restoreLots = (data: LoyaltyData, moves: LotMove[], centi: number) => {
  let left = centi;

  return moves.toReversed().flatMap((move) => {
    const part = Math.min(move.centi, left);
    const lot = data.lots.find((each) => each.id === move.lotId);

    left -= part;

    if (lot) lot.remaining += part;

    return part > 0 ? [{ lotId: move.lotId, centi: part }] : [];
  });
};

/**
 * Moves the balance's lots by a change of `delta` to `available` (`before` it), for the entry
 * `entryId`: what it took or put back.
 */
export const moveLots = (
  data: LoyaltyData,
  ref: BalanceRef & { entryId: string; before: number },
  delta: number,
  policy: LotPolicy,
) => {
  if (policy.moved) return policy.moved;

  if (delta < 0) return takeLots(data, ref, Math.min(-delta, Math.max(0, ref.before)), policy);

  const backed = Math.max(0, ref.before + delta) - Math.max(0, ref.before);

  if (backed <= 0) return [];

  if (policy.restore) return restoreLots(data, policy.restore, backed);

  const { accountId, walletId, entryId } = ref;

  data.lots.push({
    id: randomUUID(),
    accountId,
    walletId,
    entryId,
    remaining: backed,
    expiresAt: null,
  });

  return [];
};

/** The moves of `taken` that the moves `given` back did not cover (core's `netMoves`). */
const netMoves = (taken: LotMove[], given: LotMove[]) => {
  const back = new Map<string, number>();

  for (const move of given) back.set(move.lotId, (back.get(move.lotId) ?? 0) + move.centi);

  return taken.flatMap((move) => {
    const returned = Math.min(move.centi, back.get(move.lotId) ?? 0);

    back.set(move.lotId, (back.get(move.lotId) ?? 0) - returned);

    return move.centi > returned ? [{ lotId: move.lotId, centi: move.centi - returned }] : [];
  });
};

/** The lots a spend took that no refund of it put back yet: where its next refund goes. */
export const refundLots = (data: LoyaltyData, spent: Entry) =>
  netMoves(
    spent.lotMoves,
    data.entries
      .filter((entry) => entry.sourceEntryId === spent.id)
      .flatMap((entry) => entry.lotMoves),
  );

/** What the earn's own lots hold now. */
export const heldOn = (data: LoyaltyData, earn: Entry) =>
  data.lots.filter((lot) => lot.entryId === earn.id).reduce((sum, lot) => sum + lot.remaining, 0);

/** The earn's points that expired on its lots and that no reversal of it took back yet. */
export const lapsedOfEarn = (data: LoyaltyData, earn: Entry) => {
  const own = new Set(data.lots.filter((lot) => lot.entryId === earn.id).map((lot) => lot.id));

  const lost = data.entries
    .filter((entry) => entry.kind === 'expire')
    .flatMap((entry) => entry.lotMoves)
    .filter((move) => own.has(move.lotId))
    .reduce((sum, move) => sum + move.centi, 0);

  const reversed = data.entries
    .filter((entry) => entry.sourceEntryId === earn.id)
    .reduce((sum, back) => sum + back.expiredDelta, 0);

  return lost + reversed;
};

/** Every lot of the balance passes its expiry now, as if its points were given to expire now. */
export const lapseLots = (data: LoyaltyData, ref: BalanceRef) => {
  for (const lot of ofBalance(data, ref)) lot.expiresAt = Date.now() - 1;
};

/** The merged-away balance's lots go to the kept account, as core moves them. */
export const carryLots = (data: LoyaltyData, from: BalanceRef, intoAccountId: string) => {
  for (const lot of ofBalance(data, from)) lot.accountId = intoAccountId;
};
