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
  loseAnswer,
  loyaltyOf,
  openAccount,
  type Owner,
  passGates,
  PLUGIN,
  visibleWallet,
} from './fake-loyalty.ts';
import { lapsedOf, lapseLots, moveLots } from './fake-loyalty-lots.ts';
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

// Money and points as core converts them (`apps/api/src/modules/loyalty/points.ts`): centipoints
// and money minor units in integers, a spend's cost rounded up, what points pay rounded down.

const precisionUnit = (wallet: LoyaltyWallet) => 10 ** (2 - wallet.decimals);

const spendCost = (amount: number, wallet: LoyaltyWallet) => {
  const unit = precisionUnit(wallet);

  return Math.ceil((amount * 100) / (wallet.pointValue * unit)) * unit;
};

const moneyOf = (centi: number, wallet: LoyaltyWallet) =>
  Math.floor((centi * wallet.pointValue) / 100);

const alignDown = (centi: number, unit: number) => centi - (centi % unit);

/** A wallet's spend rules in centipoints, as core keeps them. */
const rulesOf = (wallet: LoyaltyWallet) => ({
  minBalance:
    wallet.spendRules.minBalance === null ? null : centiOf(wallet.spendRules.minBalance, wallet),
  step: wallet.spendRules.step === null ? null : centiOf(wallet.spendRules.step, wallet),
  maxShare: wallet.spendRules.maxShare,
});

/** Why the account or wallet can't pay with points at all (core's `quote.ts`). */
const blockOf = (wallet: LoyaltyWallet, account: Account | undefined, available: number) => {
  if (wallet.archivedAt) return 'archived' as const;

  if (account?.status === 'closed') return 'closed' as const;

  if (account?.status === 'frozen') return 'frozen' as const;

  const { minBalance } = rulesOf(wallet);

  return minBalance !== null && available < minBalance ? ('minBalance' as const) : null;
};

/** Why the most points may pay comes to nothing. */
const emptyBecause = (wallet: LoyaltyWallet, available: number) => {
  const { maxShare, step } = rulesOf(wallet);

  if (available <= 0) return 'empty' as const;

  if (step !== null && available < step) return 'step' as const;

  if (maxShare !== null) return 'maxShare' as const;

  return step === null ? ('empty' as const) : ('step' as const);
};

/** The most money, at most `share`, a spend by `amount` may pay with `available` points. */
const mostPaid = (wallet: LoyaltyWallet, available: number, share: number) => {
  const { step } = rulesOf(wallet);

  if (step === null) {
    return Math.min(share, moneyOf(alignDown(available, precisionUnit(wallet)), wallet));
  }

  const cost = spendCost(share, wallet);

  if (cost <= available && cost % step === 0) return share;

  return moneyOf(Math.min(alignDown(available, step), alignDown(cost, step)), wallet);
};

/** The most of `amount` points may pay now, as core's quote works it out. */
const quote = (data: LoyaltyData, input: Owner & { walletId: string; amount: number }) => {
  called(data, 'quote', input);

  const wallet = visibleWallet(data, input.walletId);

  checkOwnerType(wallet, input.ownerType);

  const account = accountOf(data, input);
  const row = account ? data.balances.get(balanceKey(account.id, wallet.id)) : undefined;
  const lapsed = account ? lapsedOf(data, { accountId: account.id, walletId: wallet.id }) : 0;
  const available = Math.max(0, (row?.available ?? 0) - lapsed);
  const unit = precisionUnit(wallet);
  const earned = Math.floor((input.amount * 100) / (wallet.currencyRatio * unit)) * unit;
  const answer = { available: centiToPoints(available), pointValue: wallet.pointValue };
  const quoted = { ...answer, earns: centiToPoints(earned) };
  const blocked = blockOf(wallet, account, available);

  if (blocked) return { ...quoted, maxAmount: 0, points: 0, blocked };

  const { maxShare } = rulesOf(wallet);
  const share = maxShare === null ? input.amount : Math.floor((input.amount * maxShare) / 100);
  const maxAmount = mostPaid(wallet, available, share);

  if (maxAmount <= 0) {
    return { ...quoted, maxAmount: 0, points: 0, blocked: emptyBecause(wallet, available) };
  }

  return {
    ...quoted,
    maxAmount,
    points: centiToPoints(spendCost(maxAmount, wallet)),
    blocked: null,
  };
};

type EntriesQuery = Owner & {
  targetType?: string;
  targetId?: string;
  kind?: string;
};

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

/**
 * `core.forOrg(orgId).loyalty` and `.loyaltyWallets`, as sales calls them. `ownerExists` says
 * whether core has an owner (an account opens only for one it has). Each call waits at a gate a
 * test set for it.
 */
export const fakeLoyalty = (orgId: string, ownerExists: (owner: Owner) => boolean) => {
  const data = loyaltyOf(orgId);

  data.ownerExists = ownerExists;

  /** The procedure, run once the gates let its call through. */
  const at =
    <I extends Record<string, unknown>, O>(procedure: string, work: (input: I) => O) =>
    async (input: I) => {
      const call = { procedure, input: { ...input } };

      await passGates(data, call);

      const answer = work(input);

      loseAnswer(data, call);

      return answer;
    };

  return {
    loyalty: {
      balance: at('balance', (input: Owner & { walletId?: string }) => balance(data, input)),
      entries: at('entries', (input: EntriesQuery) => entries(data, input)),
      quote: at('quote', (input: Owner & { walletId: string; amount: number }) =>
        quote(data, input),
      ),
      earn: at('earn', (input: Parameters<typeof earn>[1]) => earn(data, input)),
      spend: at('spend', (input: Parameters<typeof spend>[1]) => spend(data, input)),
      refundSpend: at('refundSpend', (input: Parameters<typeof refundSpend>[1]) =>
        refundSpend(data, input),
      ),
      settle: at('settle', (input: Parameters<typeof settle>[1]) => settle(data, input)),
      setTier: at('setTier', (input: Parameters<typeof setTier>[1]) => setTier(data, input)),
    },
    loyaltyWallets: {
      list: at('wallets.list', (input: { includeArchived?: boolean }) => {
        called(data, 'wallets.list', input);

        return { data: listed(data, input.includeArchived) };
      }),
      get: at('wallets.get', ({ id }: { id: string }) => {
        called(data, 'wallets.get', { id });

        return visibleWallet(data, id);
      }),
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
    resetLastPeriod: null,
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

  const account = openAccount(data, owner, false);
  const row = balanceRow(data, account.id, walletId);
  const centi = centiOf(points, wallet);
  const ref = { accountId: account.id, walletId, entryId: randomUUID(), before: row.available };

  moveLots(data, ref, centi, {});
  row.available += centi;
};

/**
 * Every point the owner holds in the wallet passes its expiry now, and so do the lots spends took
 * them from: points a refund puts back there expire too. Points given later don't.
 */
export const lapsePoints = (orgId: string, owner: Owner, walletId: string) => {
  const data = loyaltyOf(orgId);

  lapseLots(data, { accountId: openAccount(data, owner, false).id, walletId });
};

/** What the owner holds in the wallet, in points, as core reads it; zeros before any write. */
export const pointsIn = (orgId: string, owner: Owner, walletId: string) => {
  const data = loyaltyOf(orgId);
  const account = accountOf(data, owner);
  const row = account ? data.balances.get(balanceKey(account.id, walletId)) : undefined;
  const lapsed = account ? lapsedOf(data, { accountId: account.id, walletId }) : 0;

  return {
    available: centiToPoints((row?.available ?? 0) - lapsed),
    pending: centiToPoints(row?.pending ?? 0),
    tier: row?.tier ?? null,
  };
};

/** Sets the owner's tier in core, as a member would by hand. */
export const tierIn = (orgId: string, owner: Owner, walletId: string, tier: string) => {
  const data = loyaltyOf(orgId);

  balanceRow(data, openAccount(data, owner, false).id, walletId).tier = tier;
};

/** Freezes or closes the owner's account in core. */
export const accountStatus = (orgId: string, owner: Owner, status: Account['status']) => {
  openAccount(loyaltyOf(orgId), owner, false).status = status;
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

/**
 * Holds the first call `matches` picks at core's door: `arrived` resolves with it, and it goes on
 * once `release()` runs. A test runs a second flow between the two, as concurrent requests would.
 */
export const gateLoyalty = (orgId: string, matches: (call: LoyaltyCall) => boolean) => {
  const arrived = Promise.withResolvers<LoyaltyCall>();
  const released = Promise.withResolvers<undefined>();

  loyaltyOf(orgId).gates.push({
    matches,
    arrive: arrived.resolve,
    released: released.promise.then(() => undefined),
    used: false,
  });

  return { arrived: arrived.promise, release: () => released.resolve(undefined) };
};

/**
 * The next call `matches` picks is applied in core, then its answer never reaches sales (a proxy
 * timeout, a dropped connection, sales restarting): what core did stands, sales sees a 503.
 */
export const loseLoyaltyAnswer = (orgId: string, matches: (call: LoyaltyCall) => boolean) => {
  loyaltyOf(orgId).losing = matches;
};
