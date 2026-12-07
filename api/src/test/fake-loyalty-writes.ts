import { randomUUID } from 'node:crypto';
import {
  CORE_LEDGER_KEY,
  centiToPoints,
  EarnInput,
  type LoyaltyWallet,
  RefundSpendInput,
  SetTierInput,
  SpendInput,
} from '@erxes/core-contract';
import type { z } from 'zod';
import {
  type Account,
  accountOf,
  balanceOut,
  balanceRow,
  called,
  centiOf,
  checkOpen,
  checkOwnerType,
  type Entry,
  type EntryResult,
  entryOut,
  fail,
  leftOf,
  type LoyaltyData,
  openAccount,
  type Owner,
  parsedInput,
  PLUGIN,
  writableWallet,
} from './fake-loyalty.ts';
import { dueLots, lapsedOf, type LotPolicy, moveLots, refundLots } from './fake-loyalty-lots.ts';

// Core's loyalty writes, as `apps/api/src/modules/loyalty` makes them: a key answers its first
// request again (409 DEDUPE_MISMATCH for another), spending never takes the balance below zero
// (409 INSUFFICIENT_POINTS, no account opened), and `settle` writes only the difference to what
// stands for the record.

type Spending = 'spend' | 'earn';

/** 409 WALLET_ARCHIVED and 403 ACCOUNT_FROZEN, by what the write adds. */
export const checkCan = (wallet: LoyaltyWallet, account: Account, kind: Spending | 'tier') => {
  if (wallet.archivedAt) throw fail('WALLET_ARCHIVED', 409, `${wallet.name} is archived`);

  const frozen =
    account.status === 'frozen' &&
    (kind === 'spend' || (kind === 'earn' && wallet.frozenBlocks === 'all'));

  if (frozen) throw fail('ACCOUNT_FROZEN', 403, `Loyalty account ${account.number} is frozen`);
};

/** What paying `amount` money costs in centipoints, rounded up to the wallet's smallest point. */
export const spendCost = (amount: number, wallet: LoyaltyWallet) => {
  const unit = 10 ** (2 - wallet.decimals);

  return Math.ceil((amount * 100) / (wallet.pointValue * unit)) * unit;
};

/**
 * The most points may pay of a sale of `total`, one rule for quote, spend and settle (core's
 * `shareLimit`): `maxShare` of it in money, rounded down, and what paying that costs in points.
 */
export const shareLimit = (wallet: LoyaltyWallet, total: number | undefined) => {
  const { maxShare } = wallet.spendRules;

  if (maxShare === null || total === undefined) return null;

  const money = Math.floor((total * maxShare) / 100);

  return { money, centi: spendCost(money, wallet) };
};

/** 400 SPEND_RULE for a spend of `centi` the wallet's rules refuse. */
export const checkSpendRules = (
  wallet: LoyaltyWallet,
  centi: number,
  context: { available: number; amount?: number; totalAmount?: number },
) => {
  const { minBalance, maxShare, step } = wallet.spendRules;

  if (minBalance !== null && context.available < centiOf(minBalance, wallet)) {
    throw fail('SPEND_RULE', 400, `Points can be spent once the balance reaches ${minBalance}`, {
      rule: 'minBalance',
    });
  }

  if (step !== null && centi % centiOf(step, wallet) !== 0) {
    throw fail('SPEND_RULE', 400, `Points are spent in multiples of ${step}`, { rule: 'step' });
  }

  const limit = shareLimit(wallet, context.totalAmount);

  const over =
    limit !== null &&
    (context.amount === undefined ? centi > limit.centi : context.amount > limit.money);

  if (over) {
    throw fail('SPEND_RULE', 400, `Points can pay at most ${maxShare}% of a sale`, {
      rule: 'maxShare',
    });
  }
};

export const checkAvailable = (available: number, centi: number) => {
  if (available < centi) {
    throw fail('INSUFFICIENT_POINTS', 409, 'There are not enough points', {
      available: centiToPoints(Math.max(0, available)),
    });
  }
};

/** Moves the balance and its lots by the entry, and keeps it. */
export const write = (
  data: LoyaltyData,
  account: Account,
  wallet: LoyaltyWallet,
  entry: Omit<
    Entry,
    'id' | 'availableAfter' | 'createdAt' | 'walletId' | 'accountId' | 'lotMoves' | keyof Owner
  >,
  lots: LotPolicy = {},
) => {
  const row = balanceRow(data, account.id, wallet.id);
  const id = randomUUID();
  const ref = { accountId: account.id, walletId: wallet.id, entryId: id, before: row.available };
  const lotMoves = moveLots(data, ref, entry.availableDelta, lots);

  row.available += entry.availableDelta;
  row.pending += entry.pendingDelta;

  const written: Entry = {
    ...entry,
    id,
    walletId: wallet.id,
    accountId: account.id,
    ownerType: account.ownerType,
    ownerId: account.ownerId,
    availableAfter: row.available,
    createdAt: new Date().toISOString(),
    lotMoves,
  };

  data.entries.push(written);

  return written;
};

/** What the owner's balance may use: its available points less those past their expiry. */
export const spendable = (data: LoyaltyData, account: Account | undefined, walletId: string) =>
  account
    ? balanceRow(data, account.id, walletId).available -
      lapsedOf(data, { accountId: account.id, walletId })
    : 0;

/**
 * Expires the balance's points past their expiry, the soonest lot first, as core does before any
 * write on it: as core, each with its own key, `core:expire:<lot>:<n>`.
 */
export const expireDue = (data: LoyaltyData, account: Account, wallet: LoyaltyWallet) => {
  for (const lot of dueLots(data, { accountId: account.id, walletId: wallet.id })) {
    const centi = Math.min(
      lot.remaining,
      Math.max(0, balanceRow(data, account.id, wallet.id).available),
    );

    const n = data.entries.filter(
      (entry) => entry.kind === 'expire' && entry.lotMoves.some((move) => move.lotId === lot.id),
    ).length;

    if (centi > 0) {
      const dedupeKey = `${CORE_LEDGER_KEY}expire:${lot.id}:${String(n + 1)}`;
      const expiry = { ...blank, kind: 'expire' as const, availableDelta: -centi, dedupeKey };

      write(data, account, wallet, { ...expiry, source: 'core' }, { only: lot.id });
    }
  }
};

export const blank = {
  pendingDelta: 0,
  expiredDelta: 0,
  dedupeKey: null,
  targetType: null,
  targetId: null,
  ruleRef: null,
  direction: null,
  sourceEntryId: null,
  purchaseAmount: null,
  reason: null,
};

/**
 * A keyed write in core's order: the wallet first, so a repeat is answered only while the wallet
 * lists sales (403 SOURCE_NOT_ALLOWED after); then the key: the same request answers its entry
 * and the balance now, another one is 409 DEDUPE_MISMATCH; then the owner's kind and the write.
 */
const once = (
  data: LoyaltyData,
  input: Owner & { walletId: string; dedupeKey: string },
  request: Record<string, unknown>,
  work: (wallet: LoyaltyWallet) => EntryResult,
) => {
  const wallet = writableWallet(data, input.walletId);
  const key = `${PLUGIN}:${input.dedupeKey}`;
  const stored = data.dedupe.get(key);
  const text = JSON.stringify(request);

  if (stored) {
    if (stored.request !== text) {
      throw fail('DEDUPE_MISMATCH', 409, `The key ${input.dedupeKey} was used for another request`);
    }

    return { entry: stored.entry, balance: balanceOut(data, wallet, input) };
  }

  checkOwnerType(wallet, input.ownerType);

  const result = work(wallet);

  data.dedupe.set(key, { request: text, entry: result.entry });

  return result;
};

/** The wallet a write goes to: listing sales, and holding the owner's type. */
export const writing = (data: LoyaltyData, input: Owner & { walletId: string }) => {
  const wallet = writableWallet(data, input.walletId);

  checkOwnerType(wallet, input.ownerType);

  return wallet;
};

export const earn = (data: LoyaltyData, raw: z.input<typeof EarnInput>) => {
  called(data, 'earn', raw);

  const input = parsedInput(EarnInput, raw);

  return once(data, input, { earn: raw }, (wallet) => {
    const account = openAccount(data, input);

    checkOpen(account);
    checkCan(wallet, account, 'earn');
    expireDue(data, account, wallet);

    const entry = write(data, account, wallet, {
      ...blank,
      kind: 'earn',
      availableDelta: centiOf(input.points, wallet),
      source: PLUGIN,
      dedupeKey: input.dedupeKey,
      targetType: input.targetType ?? null,
      targetId: input.targetId ?? null,
      ruleRef: input.ruleRef ?? null,
      purchaseAmount: input.purchase?.amount ?? null,
      reason: input.reason ?? null,
    });

    return { entry: entryOut(entry), balance: balanceOut(data, wallet, input) };
  });
};

export const spend = (data: LoyaltyData, raw: z.input<typeof SpendInput>) => {
  called(data, 'spend', raw);

  const input = parsedInput(SpendInput, raw);

  return once(data, input, { spend: raw }, (wallet) => {
    const centi =
      input.points === undefined
        ? spendCost(input.amount ?? 0, wallet)
        : centiOf(input.points, wallet);

    const available = spendable(data, accountOf(data, input), wallet.id);

    checkSpendRules(wallet, centi, {
      available,
      amount: input.amount,
      totalAmount: input.totalAmount,
    });
    checkAvailable(available, centi);

    const account = openAccount(data, input);

    checkOpen(account);
    checkCan(wallet, account, 'spend');
    expireDue(data, account, wallet);

    const entry = write(data, account, wallet, {
      ...blank,
      kind: 'spend',
      availableDelta: -centi,
      source: PLUGIN,
      dedupeKey: input.dedupeKey,
      targetType: input.targetType ?? null,
      targetId: input.targetId ?? null,
      reason: input.reason ?? null,
    });

    return { entry: entryOut(entry), balance: balanceOut(data, wallet, input) };
  });
};

export const refundSpend = (data: LoyaltyData, raw: z.input<typeof RefundSpendInput>) => {
  called(data, 'refundSpend', raw);

  const input = parsedInput(RefundSpendInput, raw);

  return once(data, input, { refundSpend: raw }, (wallet) => {
    const spent = data.entries.find((entry) => entry.id === input.entryId);

    if (!spent || spent.source !== PLUGIN || spent.kind !== 'spend') {
      throw fail('NOT_FOUND', 404, 'No such loyalty entry');
    }

    const left = leftOf(data, spent);
    const centi = input.points === undefined ? left : centiOf(input.points, wallet);

    if (centi > left) throw fail('REFUND_EXCEEDS', 409, 'Beyond what is left', { left });

    const account = openAccount(data, input);

    checkOpen(account);
    expireDue(data, account, wallet);

    const refund = {
      ...blank,
      kind: 'refund_spend' as const,
      availableDelta: centi,
      source: PLUGIN,
      dedupeKey: input.dedupeKey,
      targetType: spent.targetType,
      targetId: spent.targetId,
      sourceEntryId: spent.id,
      reason: input.reason ?? null,
    };

    const entry = write(data, account, wallet, refund, { restore: refundLots(data, spent) });

    return { entry: entryOut(entry), balance: balanceOut(data, wallet, input) };
  });
};

/** A tier's place among the wallet's live ones; none, or a deprecated one, sits below them. */
const rankOf = (wallet: LoyaltyWallet, key: string | null) =>
  wallet.tiers
    .filter((tier) => !tier.deprecated)
    .toSorted((a, b) => a.order - b.order)
    .findIndex((tier) => tier.key === key);

export const setTier = (data: LoyaltyData, raw: z.input<typeof SetTierInput>) => {
  called(data, 'setTier', raw);

  const input = parsedInput(SetTierInput, raw);
  const wallet = writing(data, input);

  if (wallet.tierMeasure) {
    throw fail('TIER_BY_MEASURE', 409, `${wallet.name}'s tiers follow ${wallet.tierMeasure}`);
  }

  if (
    input.tier !== null &&
    !wallet.tiers.some((tier) => tier.key === input.tier && !tier.deprecated)
  ) {
    throw fail('INVALID_INPUT', 400, `"${input.tier}" is not a tier of ${wallet.name}`);
  }

  const account = openAccount(data, input);

  checkOpen(account);
  checkCan(wallet, account, 'tier');
  expireDue(data, account, wallet);

  const row = balanceRow(data, account.id, wallet.id);

  // Only raising: decided against the tier the balance holds now, as core does under its lock.
  if (input.onlyUp && rankOf(wallet, input.tier) <= rankOf(wallet, row.tier)) {
    return { balance: balanceOut(data, wallet, input) };
  }

  if (row.tier !== input.tier) {
    row.tier = input.tier;
    row.tierSince = input.tier ? new Date().toISOString() : null;
  }

  return { balance: balanceOut(data, wallet, input) };
};
