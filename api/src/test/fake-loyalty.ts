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

// Core's loyalty ledger in memory, per organisation, as sales calls it through
// `core.forOrg(orgId).loyalty` and `.loyaltyWallets`: wallets that list sales, accounts opened on
// the first write, balances in integer centipoints, and the entries behind them.
// `fake-loyalty-writes.ts` and `fake-loyalty-settle.ts` hold the writes.

/** A balance and an entry as core's client hands them over: points, dates as ISO text. */
export type BalanceOut = z.output<typeof LoyaltyBalance>;

type EntryOut = z.output<typeof LoyaltyEntry>;

export type Owner = { ownerType: OwnerType; ownerId: string };

export type Account = Owner & {
  id: string;
  number: string;
  status: 'active' | 'frozen' | 'closed';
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

export interface LoyaltyData {
  wallets: Map<string, LoyaltyWallet>;
  accounts: Map<string, Account>;
  balances: Map<string, Balance>;
  entries: Entry[];
  /** By source and key: what the request was, and what it answered. */
  dedupe: Map<string, { request: string; result: EntryResult }>;
  calls: LoyaltyCall[];
  /** While set, every call fails as core out of reach would. */
  down: boolean;
  /** While set, the calls it picks fail as core out of reach would. */
  failing: ((call: LoyaltyCall) => boolean) | null;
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
      dedupe: new Map(),
      calls: [],
      down: false,
      failing: null,
    };
    orgs.set(orgId, data);
  }

  return data;
};

/** The plugin these tests run as: core shows it only the wallets that list it. */
export const PLUGIN = 'sales';

export const fail = (code: string, status: number, message: string, data?: unknown) =>
  new ORPCError(code, { status, message, data });

const ownerKey = (owner: Owner) => `${owner.ownerType}:${owner.ownerId}`;

export const balanceKey = (accountId: string, walletId: string) => `${accountId}:${walletId}`;

export const accountOf = (data: LoyaltyData, owner: Owner) => data.accounts.get(ownerKey(owner));

/** The owner's account, opened on the first write with ten random digits. */
export const openAccount = (data: LoyaltyData, owner: Owner) => {
  const found = accountOf(data, owner);

  if (found) return found;

  const account: Account = {
    ...owner,
    id: randomUUID(),
    number: String(Math.floor(1e9 + Math.random() * 9e9)),
    status: 'active',
  };

  data.accounts.set(ownerKey(owner), account);

  return account;
};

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
  const available = row?.available ?? 0;

  return {
    walletId: wallet.id,
    walletName: wallet.name,
    decimals: wallet.decimals,
    ...owner,
    accountId: account?.id ?? null,
    accountNumber: account?.number ?? null,
    accountStatus: account?.status ?? null,
    available: centiToPoints(available),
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

/** What is left of an earn or spend after the reversals and refunds that name it. */
export const leftOf = (data: LoyaltyData, entry: Entry) =>
  Math.abs(entry.availableDelta + entry.pendingDelta) -
  data.entries
    .filter((other) => other.sourceEntryId === entry.id)
    .reduce((sum, other) => sum + Math.abs(other.availableDelta + other.pendingDelta), 0);

/** Records the call, and fails it while core is out of reach. */
export const called = (data: LoyaltyData, procedure: string, input: Record<string, unknown>) => {
  const call = { procedure, input: { ...input } };

  data.calls.push(call);

  if (data.down || data.failing?.(call)) {
    throw fail(
      'SERVICE_UNAVAILABLE',
      503,
      'erxes loyalty could not be reached. Try again shortly.',
    );
  }
};
