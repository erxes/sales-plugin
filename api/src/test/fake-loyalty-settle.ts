import { centiToPoints, type LoyaltyWallet, SettleInput } from '@erxes/core-contract';
import type { z } from 'zod';
import {
  type Account,
  accountOf,
  balanceOut,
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
import { heldOn, lapsedOfEarn, refundLots } from './fake-loyalty-lots.ts';
import {
  blank,
  checkAvailable,
  checkCan,
  checkSpendRules,
  expireDue,
  spendable,
  write,
  writing,
} from './fake-loyalty-writes.ts';

// Core's `loyalty.settle` in memory: what stands for a record's key (its earns or spends, less
// what was taken back) is compared with what the record asks for, and only the difference is
// written, after the balance's points past their expiry expire: more earns or spends it, less
// takes it back from the newest entries first. Spending uses no expired points, and taking back
// an earn whose points expired makes debt only of what the owner spent.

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

/**
 * Takes back `part` of an earn: what is left on its lots, then what of it expired (gone already,
 * so it moves nothing), then the rest, which the owner spent, from other points or as debt.
 */
const reverseEarn = (data: LoyaltyData, locked: Locked, earn: Entry, part: number) => {
  const beyondLots = Math.max(0, part - heldOn(data, earn));
  const expired = beyondLots > 0 ? Math.min(beyondLots, lapsedOfEarn(data, earn)) : 0;

  const entry = {
    ...blank,
    kind: 'reverse' as const,
    availableDelta: expired - part,
    expiredDelta: expired ? -expired : 0,
    source: PLUGIN,
    targetType: earn.targetType,
    targetId: earn.targetId,
    ruleRef: earn.ruleRef,
    sourceEntryId: earn.id,
  };

  return write(data, locked.account, locked.wallet, entry, { prefer: earn.id });
};

/** Gives `part` of a spend back, onto the lots it took that earlier refunds didn't. */
const refundSpent = (data: LoyaltyData, locked: Locked, spent: Entry, part: number) => {
  const entry = {
    ...blank,
    kind: 'refund_spend' as const,
    availableDelta: part,
    source: PLUGIN,
    targetType: spent.targetType,
    targetId: spent.targetId,
    ruleRef: spent.ruleRef,
    sourceEntryId: spent.id,
  };

  return write(data, locked.account, locked.wallet, entry, { restore: refundLots(data, spent) });
};

interface Locked {
  wallet: LoyaltyWallet;
  account: Account;
}

/** Takes `centi` back from the record's entries, newest first. */
const settleLess = (
  data: LoyaltyData,
  locked: Locked,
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
        entry.kind === 'earn'
          ? reverseEarn(data, locked, entry, part)
          : refundSpent(data, locked, entry, part),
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
  const available = spendable(data, account, wallet.id);
  const record = { targetType: input.targetType, targetId: input.targetId };

  if (diff > 0) {
    checkCan(wallet, account, input.direction);

    if (input.direction === 'spend') {
      const already = target - diff;

      checkSpendRules(wallet, target, {
        available: available + already,
        totalAmount: input.totalAmount,
      });
      checkAvailable(available, diff);
    }

    expireDue(data, account, wallet);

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

  expireDue(data, account, wallet);

  const entries = diff < 0 ? settleLess(data, { wallet, account }, standing, -diff) : [];

  return {
    entries: entries.map(entryOut),
    points: centiToPoints(target),
    balance: balanceOut(data, wallet, input),
  };
};
