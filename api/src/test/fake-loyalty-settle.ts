import { centiToPoints, type LoyaltyWallet, SettleInput } from '@erxes/core-contract';
import type { z } from 'zod';
import {
  type Account,
  accountOf,
  balanceOut,
  balanceRow,
  called,
  centiOf,
  checkOpen,
  type Entry,
  entryOut,
  familyOf,
  leftOf,
  type LoyaltyData,
  openAccount,
  parsedInput,
  PLUGIN,
} from './fake-loyalty.ts';
import {
  blank,
  checkAvailable,
  checkCan,
  checkSpendRules,
  write,
  writing,
} from './fake-loyalty-writes.ts';

// Core's `loyalty.settle` in memory: what stands for a record's key (its earns or spends, less
// what was taken back) is compared with what the record asks for, and only the difference is
// written: more earns or spends it, less takes it back from the newest entries first.

type Settle = z.output<typeof SettleInput>;

/**
 * The record's entries for the key, newest first, with what is left of each: those of accounts
 * merged into this one too, so a record settled again after a merge moves only the difference.
 */
const standingOf = (data: LoyaltyData, account: Account, input: Settle) => {
  const family = familyOf(data, account);

  return data.entries
    .filter(
      (entry) =>
        family.has(entry.accountId) &&
        entry.walletId === input.walletId &&
        entry.source === PLUGIN &&
        entry.targetType === input.targetType &&
        entry.targetId === input.targetId &&
        entry.ruleRef === (input.ruleRef ?? null) &&
        entry.direction === input.direction &&
        entry.kind === input.direction,
    )
    .toReversed()
    .map((entry) => ({ entry, left: leftOf(data, entry) }));
};

/** Takes `centi` back from the record's entries, newest first: reversals may leave debt. */
const settleLess = (
  data: LoyaltyData,
  wallet: LoyaltyWallet,
  account: Account,
  standing: ReturnType<typeof standingOf>,
  centi: number,
) => {
  const written: Entry[] = [];
  let left = centi;

  for (const { entry, left: open } of standing) {
    const part = Math.min(open, left);

    if (part > 0) {
      left -= part;
      written.push(
        write(data, account, wallet, {
          ...blank,
          kind: entry.kind === 'earn' ? 'reverse' : 'refund_spend',
          availableDelta: entry.kind === 'earn' ? -part : part,
          source: PLUGIN,
          targetType: entry.targetType,
          targetId: entry.targetId,
          ruleRef: entry.ruleRef,
          sourceEntryId: entry.id,
        }),
      );
    }
  }

  return written;
};

export const settle = (data: LoyaltyData, raw: z.input<typeof SettleInput>) => {
  called(data, 'settle', raw);

  const input = parsedInput(SettleInput, raw);
  const wallet = writing(data, input);
  const target = centiOf(input.points, wallet);

  // Nothing stands for an owner without an account: settling to zero opens none.
  if (target === 0 && !accountOf(data, input)) {
    return { entries: [], points: 0, balance: balanceOut(data, wallet, input) };
  }

  const account = openAccount(data, input);

  checkOpen(account);

  const standing = standingOf(data, account, input);
  const diff = target - standing.reduce((sum, item) => sum + item.left, 0);
  const row = balanceRow(data, account.id, wallet.id);
  const record = { targetType: input.targetType, targetId: input.targetId };

  if (diff > 0) {
    checkCan(wallet, account, input.direction);

    if (input.direction === 'spend') {
      const already = target - diff;

      checkSpendRules(wallet, target, {
        available: row.available + already,
        totalAmount: input.totalAmount,
      });
      checkAvailable(row.available, diff);
    }

    const entry = write(data, account, wallet, {
      ...blank,
      ...record,
      kind: input.direction,
      availableDelta: input.direction === 'earn' ? diff : -diff,
      source: PLUGIN,
      ruleRef: input.ruleRef ?? null,
      direction: input.direction,
      purchaseAmount: input.purchase?.amount ?? null,
    });

    return {
      entries: [entryOut(entry)],
      points: centiToPoints(target),
      balance: balanceOut(data, wallet, input),
    };
  }

  const entries = diff < 0 ? settleLess(data, wallet, account, standing, -diff) : [];

  return {
    entries: entries.map(entryOut),
    points: centiToPoints(target),
    balance: balanceOut(data, wallet, input),
  };
};
