import { randomUUID } from 'node:crypto';
import {
  centiToPoints,
  type EarnInput,
  type LoyaltyWallet,
  type RefundSpendInput,
  type SetTierInput,
  type SpendInput,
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
  PLUGIN,
  writableWallet,
} from './fake-loyalty.ts';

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

/** 400 SPEND_RULE for a spend of `centi` the wallet's rules refuse. */
export const checkSpendRules = (
  wallet: LoyaltyWallet,
  centi: number,
  context: { available: number; amount?: number; totalAmount?: number },
) => {
  const { minBalance, maxShare, step } = wallet.spendRules;
  const paid = context.amount === undefined ? centi * wallet.pointValue : context.amount * 100;

  if (minBalance !== null && context.available < centiOf(minBalance, wallet)) {
    throw fail('SPEND_RULE', 400, `Points can be spent once the balance reaches ${minBalance}`, {
      rule: 'minBalance',
    });
  }

  if (step !== null && centi % centiOf(step, wallet) !== 0) {
    throw fail('SPEND_RULE', 400, `Points are spent in multiples of ${step}`, { rule: 'step' });
  }

  const total = context.totalAmount;

  if (maxShare !== null && total !== undefined && paid > total * maxShare) {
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

/** Moves the balance by the entry and keeps it. */
export const write = (
  data: LoyaltyData,
  account: Account,
  wallet: LoyaltyWallet,
  entry: Omit<
    Entry,
    'id' | 'availableAfter' | 'createdAt' | 'walletId' | 'accountId' | keyof Owner
  >,
) => {
  const row = balanceRow(data, account.id, wallet.id);

  row.available += entry.availableDelta;
  row.pending += entry.pendingDelta;

  const written: Entry = {
    ...entry,
    id: randomUUID(),
    walletId: wallet.id,
    accountId: account.id,
    ownerType: account.ownerType,
    ownerId: account.ownerId,
    availableAfter: row.available,
    createdAt: new Date().toISOString(),
  };

  data.entries.push(written);

  return written;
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

/** A request's key: the same request answers what it answered; another one is 409. */
const once = (
  data: LoyaltyData,
  key: string,
  request: Record<string, unknown>,
  work: () => EntryResult,
) => {
  const stored = data.dedupe.get(`${PLUGIN}:${key}`);
  const text = JSON.stringify(request);

  if (stored) {
    if (stored.request !== text) throw fail('DEDUPE_MISMATCH', 409, 'The key was used before');

    return stored.result;
  }

  const result = work();

  data.dedupe.set(`${PLUGIN}:${key}`, { request: text, result });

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

  return once(data, raw.dedupeKey, { earn: raw }, () => {
    const wallet = writing(data, raw);
    const account = openAccount(data, raw);

    checkOpen(account);
    checkCan(wallet, account, 'earn');

    const entry = write(data, account, wallet, {
      ...blank,
      kind: 'earn',
      availableDelta: centiOf(raw.points, wallet),
      source: PLUGIN,
      dedupeKey: raw.dedupeKey,
      targetType: raw.targetType ?? null,
      targetId: raw.targetId ?? null,
      ruleRef: raw.ruleRef ?? null,
      purchaseAmount: raw.purchase?.amount ?? null,
      reason: raw.reason ?? null,
    });

    return { entry: entryOut(entry), balance: balanceOut(data, wallet, raw) };
  });
};

/** What paying `amount` costs, rounded up to the wallet's smallest point. */
const costOf = (amount: number, wallet: LoyaltyWallet) => {
  const unit = 10 ** (2 - wallet.decimals);

  return Math.ceil((amount * 100) / (wallet.pointValue * unit)) * unit;
};

export const spend = (data: LoyaltyData, raw: z.input<typeof SpendInput>) => {
  called(data, 'spend', raw);

  return once(data, raw.dedupeKey, { spend: raw }, () => {
    const wallet = writing(data, raw);

    const centi =
      raw.points === undefined ? costOf(raw.amount ?? 0, wallet) : centiOf(raw.points, wallet);

    const existing = accountOf(data, raw);
    const available = existing ? balanceRow(data, existing.id, wallet.id).available : 0;

    checkSpendRules(wallet, centi, { available, amount: raw.amount, totalAmount: raw.totalAmount });
    checkAvailable(available, centi);

    const account = openAccount(data, raw);

    checkOpen(account);
    checkCan(wallet, account, 'spend');

    const entry = write(data, account, wallet, {
      ...blank,
      kind: 'spend',
      availableDelta: -centi,
      source: PLUGIN,
      dedupeKey: raw.dedupeKey,
      targetType: raw.targetType ?? null,
      targetId: raw.targetId ?? null,
      reason: raw.reason ?? null,
    });

    return { entry: entryOut(entry), balance: balanceOut(data, wallet, raw) };
  });
};

export const refundSpend = (data: LoyaltyData, raw: z.input<typeof RefundSpendInput>) => {
  called(data, 'refundSpend', raw);

  return once(data, raw.dedupeKey, { refundSpend: raw }, () => {
    const wallet = writing(data, raw);
    const spent = data.entries.find((entry) => entry.id === raw.entryId);

    if (!spent || spent.source !== PLUGIN || spent.kind !== 'spend') {
      throw fail('NOT_FOUND', 404, 'No such loyalty entry');
    }

    const left = leftOf(data, spent);
    const centi = raw.points === undefined ? left : centiOf(raw.points, wallet);

    if (centi > left) throw fail('REFUND_EXCEEDS', 409, 'Beyond what is left', { left });

    const account = openAccount(data, raw);

    checkOpen(account);

    const entry = write(data, account, wallet, {
      ...blank,
      kind: 'refund_spend',
      availableDelta: centi,
      source: PLUGIN,
      dedupeKey: raw.dedupeKey,
      targetType: spent.targetType,
      targetId: spent.targetId,
      sourceEntryId: spent.id,
      reason: raw.reason ?? null,
    });

    return { entry: entryOut(entry), balance: balanceOut(data, wallet, raw) };
  });
};

export const setTier = (data: LoyaltyData, raw: z.input<typeof SetTierInput>) => {
  called(data, 'setTier', raw);

  const wallet = writing(data, raw);

  if (wallet.tierMeasure) {
    throw fail('TIER_BY_MEASURE', 409, `${wallet.name}'s tiers follow ${wallet.tierMeasure}`);
  }

  if (
    raw.tier !== null &&
    !wallet.tiers.some((tier) => tier.key === raw.tier && !tier.deprecated)
  ) {
    throw fail('INVALID_INPUT', 400, `"${raw.tier}" is not a tier of ${wallet.name}`);
  }

  const account = openAccount(data, raw);

  checkOpen(account);
  checkCan(wallet, account, 'tier');

  const row = balanceRow(data, account.id, wallet.id);

  if (row.tier !== raw.tier) {
    row.tier = raw.tier;
    row.tierSince = raw.tier ? new Date().toISOString() : null;
  }

  return { balance: balanceOut(data, wallet, raw) };
};
