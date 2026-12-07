import { randomUUID } from 'node:crypto';
import {
  centiToPoints,
  type LoyaltyBalance,
  type LoyaltyEntry,
  type LoyaltyWallet,
  pointsToCenti,
} from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import type { z } from 'zod';
import type { OwnerType } from '#/db/schema/loyalty.ts';
import { type Lot, type LotMove, lapsedOf } from './fake-loyalty-lots.ts';

// Core's loyalty ledger in memory, per organisation, as sales calls it through
// `core.forOrg(orgId).loyalty` and `.loyaltyWallets`: wallets that list sales, accounts opened on
// the first write (for owners core has: 404 otherwise), balances in integer centipoints, and the
// entries behind them. Accounts merge as core merges contacts: the merged-away one closes into
// the kept one, whose settles count both. Calls can be held at a gate, so a test runs two flows
// interleaved as concurrent requests to core would. `fake-loyalty-writes.ts` and
// `fake-loyalty-settle.ts` hold the writes, `fake-loyalty-merge.ts` the merges, and
// `fake-loyalty-lots.ts` the lots behind the points, which expire.

/** A balance and an entry as core's client hands them over: points, dates as ISO text. */
export type BalanceOut = z.output<typeof LoyaltyBalance>;

type EntryOut = z.output<typeof LoyaltyEntry>;

export type Owner = { ownerType: OwnerType; ownerId: string };

export type Account = Owner & {
  id: string;
  number: string;
  status: 'active' | 'frozen' | 'closed';
  /** The account a merge closed this one into; its settles count this one's entries. */
  mergedInto: string | null;
};

/** One wallet's balance of an account, in centipoints. */
interface Balance {
  available: number;
  pending: number;
  tier: string | null;
  tierSince: string | null;
}

/** An entry as core keeps it: deltas in centipoints, `source` the plugin or `core`. */
export interface Entry {
  id: string;
  walletId: string;
  accountId: string;
  ownerType: OwnerType;
  ownerId: string;
  kind: EntryOut['kind'];
  availableDelta: number;
  pendingDelta: number;
  /** A reversal's part that had expired already: counted as taken back, moving no points. */
  expiredDelta: number;
  availableAfter: number;
  source: string;
  dedupeKey: string | null;
  targetType: string | null;
  targetId: string | null;
  ruleRef: string | null;
  direction: 'earn' | 'spend' | null;
  sourceEntryId: string | null;
  purchaseAmount: number | null;
  reason: string | null;
  createdAt: string;
  /** What it took off lots or put back on them. */
  lotMoves: LotMove[];
}

/** What a keyed write answers: its entry, and the balance after it. */
export interface EntryResult {
  entry: EntryOut;
  balance: BalanceOut;
}

/** A procedure sales called, with what it sent. */
export interface LoyaltyCall {
  procedure: string;
  input: Record<string, unknown>;
}

/** Holds the first call `matches` picks until the test releases it. */
interface Gate {
  matches: (call: LoyaltyCall) => boolean;
  arrive: (call: LoyaltyCall) => void;
  released: Promise<void>;
  used: boolean;
}

export interface LoyaltyData {
  wallets: Map<string, LoyaltyWallet>;
  accounts: Map<string, Account>;
  balances: Map<string, Balance>;
  entries: Entry[];
  lots: Lot[];
  /** By source and key: what the request was, and the entry it wrote. */
  dedupe: Map<string, { request: string; entry: EntryResult['entry'] }>;
  calls: LoyaltyCall[];
  /** While set, every call fails as core out of reach would. */
  down: boolean;
  /** While set, the calls it picks fail as core out of reach would. */
  failing: ((call: LoyaltyCall) => boolean) | null;
  /** Whether core has the owner: an account opens only for one it has. */
  ownerExists: (owner: Owner) => boolean;
  gates: Gate[];
  /** The next call it picks is applied, then its answer is lost on the way back. */
  losing: ((call: LoyaltyCall) => boolean) | null;
}

const orgs = new Map<string, LoyaltyData>();

export const loyaltyOf = (orgId: string) => {
  let data = orgs.get(orgId);

  if (!data) {
    data = {
      wallets: new Map(),
      accounts: new Map(),
      balances: new Map(),
      entries: [],
      lots: [],
      dedupe: new Map(),
      calls: [],
      down: false,
      failing: null,
      ownerExists: () => true,
      gates: [],
      losing: null,
    };
    orgs.set(orgId, data);
  }

  return data;
};

/** The plugin these tests run as: core shows it only the wallets that list it. */
export const PLUGIN = 'sales';

export const fail = (code: string, status: number, message: string, data?: unknown) =>
  new ORPCError(code, { status, message, data });

/**
 * The request as core's router reads it: 400 INVALID_INPUT for one the contract refuses, such as
 * a key starting with `core:`, which core keeps for its own writes.
 */
export const parsedInput = <S extends z.ZodType>(schema: S, raw: unknown): z.output<S> => {
  const parsed = schema.safeParse(raw);

  if (!parsed.success) {
    throw fail('INVALID_INPUT', 400, 'The request is not valid', {
      issues: parsed.error.issues.map(({ path, message }) => ({ path, message })),
    });
  }

  return parsed.data;
};

const ownerKey = (owner: Owner) => `${owner.ownerType}:${owner.ownerId}`;

export const balanceKey = (accountId: string, walletId: string) => `${accountId}:${walletId}`;

export const accountOf = (data: LoyaltyData, owner: Owner) => data.accounts.get(ownerKey(owner));

/**
 * The owner's account, opened on the first write with ten random digits; 404 for an owner core
 * doesn't have, as core checks before it opens one. `checked: false` is core's own state a test
 * sets up (points a member gave, a merge).
 */
export const openAccount = (data: LoyaltyData, owner: Owner, checked = true) => {
  const found = accountOf(data, owner);

  if (found) return found;

  if (checked && !data.ownerExists(owner)) {
    throw fail('NOT_FOUND', 404, `The ${owner.ownerType} ${owner.ownerId} not found`);
  }

  const account: Account = {
    ...owner,
    id: randomUUID(),
    number: String(Math.floor(1e9 + Math.random() * 9e9)),
    status: 'active',
    mergedInto: null,
  };

  data.accounts.set(ownerKey(owner), account);

  return account;
};

/** The account and those merged into it: a settle on it counts all of their entries. */
export const familyOf = (data: LoyaltyData, account: Account) =>
  new Set([
    account.id,
    ...[...data.accounts.values()]
      .filter((other) => other.mergedInto === account.id)
      .map((other) => other.id),
  ]);

export const balanceRow = (data: LoyaltyData, accountId: string, walletId: string) => {
  const key = balanceKey(accountId, walletId);
  const found = data.balances.get(key);

  if (found) return found;

  const row: Balance = { available: 0, pending: 0, tier: null, tierSince: null };

  data.balances.set(key, row);

  return row;
};

const listsPlugin = (wallet: LoyaltyWallet) => wallet.plugins.includes(PLUGIN);

/** A wallet sales may read: 404 for one that is gone or doesn't list it. */
export const visibleWallet = (data: LoyaltyData, id: string) => {
  const wallet = data.wallets.get(id);

  if (!wallet || !listsPlugin(wallet)) throw fail('NOT_FOUND', 404, 'No such loyalty wallet');

  return wallet;
};

/** A wallet sales may write to: 403 SOURCE_NOT_ALLOWED for one that doesn't list it. */
export const writableWallet = (data: LoyaltyData, id: string) => {
  const wallet = data.wallets.get(id);

  if (!wallet) throw fail('NOT_FOUND', 404, 'No such loyalty wallet');

  if (!listsPlugin(wallet)) {
    throw fail('SOURCE_NOT_ALLOWED', 403, `${wallet.name} does not list ${PLUGIN}`);
  }

  return wallet;
};

/** 409 ACCOUNT_CLOSED: a closed account takes no writes at all. */
export const checkOpen = (account: Account) => {
  if (account.status === 'closed') {
    throw fail('ACCOUNT_CLOSED', 409, `Loyalty account ${account.number} is closed`);
  }
};

export const checkOwnerType = (wallet: LoyaltyWallet, ownerType: string) => {
  if (wallet.ownerType !== ownerType) {
    throw fail(
      'OWNER_TYPE_MISMATCH',
      400,
      `${wallet.name} holds ${wallet.ownerType} points, not ${ownerType} points`,
    );
  }
};

/** `points` in centipoints, or 400 POINTS_PRECISION past the wallet's decimals. */
export const centiOf = (points: number, wallet: LoyaltyWallet) => {
  const centi = pointsToCenti(points, wallet.decimals);

  if (centi === null) {
    throw fail('POINTS_PRECISION', 400, `At most ${wallet.decimals} decimals`, {
      decimals: wallet.decimals,
    });
  }

  return centi;
};

/** The balance as core answers it: points, with the wallet and account named. */
export const balanceOut = (data: LoyaltyData, wallet: LoyaltyWallet, owner: Owner): BalanceOut => {
  const account = accountOf(data, owner);
  const row = account ? data.balances.get(balanceKey(account.id, wallet.id)) : undefined;
  const lapsed = account ? lapsedOf(data, { accountId: account.id, walletId: wallet.id }) : 0;
  const available = row?.available ?? 0;

  return {
    walletId: wallet.id,
    walletName: wallet.name,
    decimals: wallet.decimals,
    ...owner,
    accountId: account?.id ?? null,
    accountNumber: account?.number ?? null,
    accountStatus: account?.status ?? null,
    available: centiToPoints(available - lapsed),
    held: 0,
    pending: centiToPoints(row?.pending ?? 0),
    debt: centiToPoints(Math.max(0, -available)),
    tier: row?.tier ?? null,
    tierSince: row?.tierSince ?? null,
    level: null,
    levelSince: null,
    xp: 0,
    expiringSoon: 0,
    expiringAt: null,
  };
};

/** An entry as core answers it: points, not centipoints. */
export const entryOut = (entry: Entry): EntryOut => ({
  id: entry.id,
  accountId: entry.accountId,
  walletId: entry.walletId,
  ownerType: entry.ownerType,
  ownerId: entry.ownerId,
  kind: entry.kind,
  availableDelta: centiToPoints(entry.availableDelta),
  heldDelta: 0,
  pendingDelta: centiToPoints(entry.pendingDelta),
  expiredDelta: centiToPoints(entry.expiredDelta),
  availableAfter: centiToPoints(entry.availableAfter),
  source: entry.source,
  dedupeKey: entry.dedupeKey,
  actorType: 'plugin',
  actorId: entry.source,
  viaType: null,
  viaId: null,
  viaName: null,
  targetType: entry.targetType,
  targetId: entry.targetId,
  ruleRef: entry.ruleRef,
  direction: entry.direction,
  sourceEntryId: entry.sourceEntryId,
  holdId: null,
  invoiceId: null,
  purchaseAmount: entry.purchaseAmount,
  countedAt: entry.createdAt,
  breakdown: null,
  reason: entry.reason,
  createdAt: entry.createdAt,
});

/** What a reversal or refund took back of its entry, positive: expired points included. */
const takenBack = (back: Entry) =>
  Math.abs(back.availableDelta + back.pendingDelta + back.expiredDelta);

/** What is left of an earn or spend after the reversals and refunds that name it. */
export const leftOf = (data: LoyaltyData, entry: Entry) =>
  Math.abs(entry.availableDelta + entry.pendingDelta) -
  data.entries
    .filter((other) => other.sourceEntryId === entry.id)
    .reduce((sum, other) => sum + takenBack(other), 0);

/** Waits while a gate holds the call: a test lets it through when the other flow got far enough. */
export const passGates = async (data: LoyaltyData, call: LoyaltyCall) => {
  const gate = data.gates.find((each) => !each.used && each.matches(call));

  if (!gate) return;

  gate.used = true;
  gate.arrive(call);
  await gate.released;
};

/** Core out of reach, as sales' client reports it. */
const unreachable = () =>
  fail('SERVICE_UNAVAILABLE', 503, 'erxes loyalty could not be reached. Try again shortly.');

/** After core applied the call: its answer is lost when the test said so, once. */
export const loseAnswer = (data: LoyaltyData, call: LoyaltyCall) => {
  if (!data.losing?.(call)) return;

  data.losing = null;

  throw unreachable();
};

/** Records the call, and fails it while core is out of reach. */
export const called = (data: LoyaltyData, procedure: string, input: Record<string, unknown>) => {
  const call = { procedure, input: { ...input } };

  data.calls.push(call);

  if (data.down || data.failing?.(call)) throw unreachable();
};
