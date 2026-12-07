import { CORE_LEDGER_KEY } from '@erxes/core-contract';
import type { OwnerType } from '#/db/schema/loyalty.ts';
import {
  type Account,
  balanceRow,
  type LoyaltyData,
  loyaltyOf,
  openAccount,
} from './fake-loyalty.ts';
import { carryLots, takeLots } from './fake-loyalty-lots.ts';
import { blank, expireDue, write } from './fake-loyalty-writes.ts';

// Core merging contacts, in memory (`apps/api/src/modules/loyalty/merge.ts`): per wallet, both
// balances' points past their expiry expire, then the merged-away owner's points (debt too), lots
// and pending points move to the kept owner's balance with a transfer entry on each side, the kept
// balance keeps the higher tier, and the merged-away account closes into the kept one. Settles on
// the kept owner then count both accounts' entries; a write naming the merged-away owner gets 409
// ACCOUNT_CLOSED. The move is keyed as core keys it (`core:merge:<from>:<to>:<wallet>`).

const tierRank = (data: LoyaltyData, walletId: string, tier: string | null) =>
  data.wallets.get(walletId)?.tiers.find((each) => each.key === tier)?.order ?? -1;

/** Moves one wallet's balance of `from` into `into`'s. */
const moveBalance = (data: LoyaltyData, from: Account, into: Account, walletId: string) => {
  const wallet = data.wallets.get(walletId);

  if (!wallet) throw new Error(`no wallet ${walletId}`);

  // Neither side brings points past their expiry.
  expireDue(data, from, wallet);
  expireDue(data, into, wallet);

  const moving = balanceRow(data, from.id, walletId);
  const kept = balanceRow(data, into.id, walletId);
  const { available, pending, tier } = moving;
  const moved = { ...blank, source: 'core', targetType: 'loyalty_account' };

  // Points on one side repay debt on the other: those lots go.
  const debt =
    Math.max(0, available) + Math.max(0, kept.available) - Math.max(0, available + kept.available);

  carryLots(data, { accountId: from.id, walletId }, into.id);

  const repaid = takeLots(data, { accountId: into.id, walletId }, debt, {});
  const out = { ...moved, kind: 'transfer_out' as const, targetId: into.id };
  const dedupeKey = `${CORE_LEDGER_KEY}merge:${from.ownerId}:${into.ownerId}:${walletId}`;

  write(
    data,
    from,
    wallet,
    { ...out, availableDelta: -available, pendingDelta: -pending, dedupeKey },
    { moved: [] },
  );
  write(
    data,
    into,
    wallet,
    {
      ...moved,
      kind: 'transfer_in',
      availableDelta: available,
      pendingDelta: pending,
      targetId: from.id,
    },
    { moved: repaid },
  );

  if (tierRank(data, walletId, tier) > tierRank(data, walletId, kept.tier)) {
    kept.tier = tier;
    kept.tierSince = new Date().toISOString();
  }
};

/** Core's merge of `otherIds` into `keepId`, for the loyalty they held. */
export const mergeAccounts = (
  orgId: string,
  ownerType: OwnerType,
  keepId: string,
  otherIds: string[],
) => {
  const data = loyaltyOf(orgId);

  const merging = [...data.accounts.values()].filter(
    (account) => account.ownerType === ownerType && otherIds.includes(account.ownerId),
  );

  if (!merging.length) return;

  const into = openAccount(data, { ownerType, ownerId: keepId }, false);

  // A frozen account merged away freezes the kept one, so a merge frees no points a member froze;
  // a kept account frozen already stays as it was.
  if (into.status === 'active' && merging.some((account) => account.status === 'frozen')) {
    into.status = 'frozen';
  }

  for (const from of merging) {
    const walletIds = [...data.balances.keys()]
      .filter((key) => key.startsWith(`${from.id}:`))
      .map((key) => key.slice(from.id.length + 1));

    for (const walletId of walletIds) moveBalance(data, from, into, walletId);

    // Accounts merged into this one before count for the kept one now.
    for (const other of data.accounts.values()) {
      if (other.mergedInto === from.id) other.mergedInto = into.id;
    }

    from.status = 'closed';
    from.mergedInto = into.id;
  }
};
