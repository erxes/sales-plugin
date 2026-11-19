import { vi } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import type { clientAs } from '#/test/client.ts';
import { addCustomer } from '#/test/fake-core.ts';
import { runPeriods } from '../runs.ts';
import { refundTarget, settleTarget, type TargetChange } from '../targets.ts';

type Client = ReturnType<typeof clientAs>;

/** A customer wallet with ₮1 a point both ways; `fields` change any setting. */
export const walletIn = (
  client: Client,
  fields: Partial<Parameters<Client['loyaltyWallets']['create']>[0]> = {},
) =>
  client.loyaltyWallets.create({
    name: `Wallet ${Math.random()}`,
    ownerType: 'customer',
    currencyRatio: 100,
    pointValue: 100,
    ...fields,
  });

export const customerIn = (orgId: string, firstName = 'Bat') => addCustomer(orgId, { firstName });

/** What the selling side does: earn or pay with points for a record. */
export const settle = (orgId: string, change: Omit<TargetChange, 'via' | 'campaignId'>) =>
  withOrg(orgId, (tx) =>
    settleTarget(tx, orgId, { campaignId: null, via: { createdBy: 'cashier' }, ...change }),
  );

export const refund = (orgId: string, targetType: string, targetId: string) =>
  withOrg(orgId, (tx) =>
    refundTarget(tx, orgId, { targetType, targetId }, { createdBy: 'cashier' }),
  );

/** The customer's balance in the wallet: spendable, pending and tier. */
export const balanceOf = async (client: Client, customerId: string, walletId: string) => {
  const account = await client.loyaltyAccounts.ofOwner({
    ownerType: 'customer',
    ownerId: customerId,
  });

  const balance = account?.balances.find((item) => item.walletId === walletId);

  return {
    balance: balance?.balance ?? 0,
    pending: balance?.pending ?? 0,
    tier: balance?.tier ?? null,
  };
};

/** The hourly period run, as if the clock read `at`; the clock stays there. */
export const runAt = (orgId: string, at: Date) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(at);

  return runPeriods(orgId);
};
