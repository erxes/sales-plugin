import { randomUUID } from 'node:crypto';
import { centiToPoints, type LoyaltyWallet } from '@erxes/core-contract';
import {
  type Account,
  accountOf,
  balanceKey,
  balanceOut,
  balanceRow,
  called,
  centiOf,
  checkOwnerType,
  entryOut,
  type LoyaltyCall,
  type LoyaltyData,
  loyaltyOf,
  openAccount,
  type Owner,
  PLUGIN,
  visibleWallet,
} from './fake-loyalty.ts';
import { settle } from './fake-loyalty-settle.ts';
import { earn, refundSpend, setTier, spend } from './fake-loyalty-writes.ts';

// What sales reads of core's loyalty (wallets, balances, a quote), the client `fakeCore` hands
// out, and what tests set up and read back: wallets, points given by core, balances, calls.

const listed = (data: LoyaltyData, includeArchived = false) =>
  [...data.wallets.values()].filter(
    (wallet) => wallet.plugins.includes(PLUGIN) && (includeArchived || !wallet.archivedAt),
  );

/** One row per live wallet of the owner's type sales sees, or the one asked for. */
const balance = (data: LoyaltyData, input: Owner & { walletId?: string }) => {
  called(data, 'balance', input);

  if (input.walletId) {
    const wallet = visibleWallet(data, input.walletId);

    checkOwnerType(wallet, input.ownerType);

    return { data: [balanceOut(data, wallet, input)] };
  }

  return {
    data: listed(data)
      .filter((wallet) => wallet.ownerType === input.ownerType)
      .map((wallet) => balanceOut(data, wallet, input)),
  };
};

/** The most of `amount` points may pay now, as core's quote works it out (without steps). */
const quote = (data: LoyaltyData, input: Owner & { walletId: string; amount: number }) => {
  called(data, 'quote', input);

  const wallet = visibleWallet(data, input.walletId);

  checkOwnerType(wallet, input.ownerType);

  const account = accountOf(data, input);
  const row = account ? data.balances.get(balanceKey(account.id, wallet.id)) : undefined;
  const available = Math.max(0, row?.available ?? 0);
  const { minBalance, maxShare } = wallet.spendRules;
  const earns = centiToPoints(Math.floor((input.amount * 100) / wallet.currencyRatio));
  const answer = { available: centiToPoints(available), pointValue: wallet.pointValue, earns };

  const blocked = wallet.archivedAt
    ? 'archived'
    : account?.status === 'closed' || account?.status === 'frozen'
      ? account.status
      : minBalance !== null && available < centiOf(minBalance, wallet)
        ? 'minBalance'
        : null;

  if (blocked) return { ...answer, maxAmount: 0, points: 0, blocked };

  const share = maxShare === null ? input.amount : Math.floor((input.amount * maxShare) / 100);
  const maxAmount = Math.min(share, Math.floor((available * wallet.pointValue) / 100));

  if (maxAmount <= 0) return { ...answer, maxAmount: 0, points: 0, blocked: 'empty' as const };

  const points = centiToPoints(Math.ceil((maxAmount * 100) / wallet.pointValue));

  return { ...answer, maxAmount, points, blocked: null };
};

interface EntriesQuery extends Owner {
  targetType?: string;
  targetId?: string;
  kind?: string;
}

/** The owner's entries in the wallets sales sees, newest first, of one record or kind. */
const entries = (data: LoyaltyData, input: EntriesQuery) => {
  called(data, 'entries', { ...input });

  const seen = new Set(listed(data, true).map((wallet) => wallet.id));

  const rows = data.entries.filter(
    (entry) =>
      seen.has(entry.walletId) &&
      entry.ownerType === input.ownerType &&
      entry.ownerId === input.ownerId &&
      (!input.targetType || entry.targetType === input.targetType) &&
      (!input.targetId || entry.targetId === input.targetId) &&
      (!input.kind || entry.kind === input.kind),
  );

  return {
    data: rows.toReversed().map(entryOut),
    pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null },
  };
};

/** `core.forOrg(orgId).loyalty` and `.loyaltyWallets`, as sales calls them. */
export const fakeLoyalty = (orgId: string) => {
  const data = loyaltyOf(orgId);

  return {
    loyalty: {
      balance: async (input: Owner & { walletId?: string }) => balance(data, input),
      entries: async (input: EntriesQuery) => entries(data, input),
      quote: async (input: Owner & { walletId: string; amount: number }) => quote(data, input),
      earn: async (input: Parameters<typeof earn>[1]) => earn(data, input),
      spend: async (input: Parameters<typeof spend>[1]) => spend(data, input),
      refundSpend: async (input: Parameters<typeof refundSpend>[1]) => refundSpend(data, input),
      settle: async (input: Parameters<typeof settle>[1]) => settle(data, input),
      setTier: async (input: Parameters<typeof setTier>[1]) => setTier(data, input),
    },
    loyaltyWallets: {
      list: async (input: { includeArchived?: boolean } = {}) => {
        called(data, 'wallets.list', input);

        return { data: listed(data, input.includeArchived) };
      },
      get: async ({ id }: { id: string }) => {
        called(data, 'wallets.get', { id });

        return visibleWallet(data, id);
      },
    },
  };
};

/** A wallet in core, listing sales unless `plugins` says otherwise: ₮1 a point both ways. */
export const addWallet = (orgId: string, fields: Partial<LoyaltyWallet> = {}): LoyaltyWallet => {
  const now = new Date().toISOString();

  const wallet: LoyaltyWallet = {
    id: randomUUID(),
    name: `Wallet ${Math.random().toString(36).slice(2, 7)}`,
    ownerType: 'customer',
    plugins: [PLUGIN],
    decimals: 0,
    pointValue: 100,
    currencyRatio: 100,
    spendRules: { minBalance: null, maxShare: null, step: null },
    expiryMode: 'none',
    expiryMonths: null,
    pendingDays: 0,
    resetPeriod: 'never',
    resetTierTo: 'keep',
    resetSince: null,
    resetLastBoundary: null,
    tiers: [],
    tierMeasure: null,
    tierWindow: 'lifetime',
    tierWindowMonths: null,
    tierCountsFrom: null,
    tierOnlyUp: false,
    levels: null,
    frozenBlocks: 'spending',
    archivedAt: null,
    createdBy: 'member',
    createdAt: now,
    updatedAt: now,
    ...fields,
  };

  loyaltyOf(orgId).wallets.set(wallet.id, wallet);

  return wallet;
};

/** Tiers as a member lists them in core, lowest first. */
export const tiersOf = (...names: string[]) =>
  names.map((name, order) => ({
    key: name.toLowerCase(),
    name,
    order,
    threshold: null,
    deprecated: false,
  }));

/** Changes a wallet in core, as a member would: archive it, take sales off its plugins. */
export const editWallet = (orgId: string, id: string, fields: Partial<LoyaltyWallet>) => {
  const data = loyaltyOf(orgId);
  const wallet = data.wallets.get(id);

  if (!wallet) throw new Error(`no wallet ${id}`);

  data.wallets.set(id, { ...wallet, ...fields });
};

/** Points core itself gives the owner (a member's adjustment): sales wrote none of them. */
export const givePoints = (orgId: string, owner: Owner, walletId: string, points: number) => {
  const data = loyaltyOf(orgId);
  const wallet = data.wallets.get(walletId);

  if (!wallet) throw new Error(`no wallet ${walletId}`);

  const account = openAccount(data, owner);
  const row = balanceRow(data, account.id, walletId);

  row.available += centiOf(points, wallet);
};

/** What the owner holds in the wallet, in points; zeros before any write. */
export const pointsIn = (orgId: string, owner: Owner, walletId: string) => {
  const data = loyaltyOf(orgId);
  const account = accountOf(data, owner);
  const row = account ? data.balances.get(balanceKey(account.id, walletId)) : undefined;

  return {
    available: centiToPoints(row?.available ?? 0),
    pending: centiToPoints(row?.pending ?? 0),
    tier: row?.tier ?? null,
  };
};

/** Sets the owner's tier in core, as a member would by hand. */
export const tierIn = (orgId: string, owner: Owner, walletId: string, tier: string) => {
  const data = loyaltyOf(orgId);

  balanceRow(data, openAccount(data, owner).id, walletId).tier = tier;
};

/** Freezes or closes the owner's account in core. */
export const accountStatus = (orgId: string, owner: Owner, status: Account['status']) => {
  openAccount(loyaltyOf(orgId), owner).status = status;
};

/** The loyalty procedures sales called, oldest first; `procedure` keeps only those. */
export const loyaltyCalls = (orgId: string, procedure?: string) =>
  loyaltyOf(orgId).calls.filter((call) => !procedure || call.procedure === procedure);

/** What sales has written in core for the owner, oldest first. */
export const entriesOf = (orgId: string, owner: Owner) =>
  loyaltyOf(orgId).entries.filter(
    (entry) => entry.ownerType === owner.ownerType && entry.ownerId === owner.ownerId,
  );

/** Core's loyalty stops answering (true) or answers again (false). */
export const setLoyaltyDown = (orgId: string, down: boolean) => {
  loyaltyOf(orgId).down = down;
};

/** The calls `failing` picks fail as core out of reach would; null answers them again. */
export const failLoyaltyCalls = (
  orgId: string,
  failing: ((call: LoyaltyCall) => boolean) | null,
) => {
  loyaltyOf(orgId).failing = failing;
};
