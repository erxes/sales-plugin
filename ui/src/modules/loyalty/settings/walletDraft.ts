import type { Client } from '@sales/api';
import { fromAmountInput, toAmountInput } from 'erxes-ui';
import { z } from 'zod';
import type { LoyaltyWallet, WalletInput } from '~/lib/types.ts';

type UpdateInput = Parameters<Client['loyaltyWallets']['update']>[0];

/** The form: the rates as typed amounts, tiers lowest first without the retired ones. */
export type WalletDraft = Omit<WalletInput, 'currencyRatio' | 'pointValue' | 'tiers'> & {
  currencyRatio: string;
  pointValue: string;
  tiers: { key?: string; name: string }[];
};

export const walletDraftOf = (
  wallet: LoyaltyWallet | undefined,
  currency: string,
): WalletDraft => ({
  name: wallet?.name ?? '',
  ownerType: wallet?.ownerType ?? 'customer',
  frozenBlocks: wallet?.frozenBlocks ?? 'spending',
  tiers: (wallet?.tiers ?? [])
    .filter((tier) => !tier.deprecated)
    .toSorted((a, b) => a.order - b.order)
    .map(({ key, name }) => ({ key, name })),
  resetPeriod: wallet?.resetPeriod ?? 'never',
  resetTierTo: wallet?.resetTierTo ?? 'keep',
  expiryMode: wallet?.expiryMode ?? 'none',
  expiryMonths: wallet?.expiryMonths ?? null,
  pendingDays: wallet?.pendingDays ?? 0,
  currencyRatio: wallet ? toAmountInput(wallet.currencyRatio, currency) : '',
  pointValue: wallet ? toAmountInput(wallet.pointValue, currency) : '',
  earnSegmentId: wallet?.earnSegmentId ?? null,
});

/** What the API takes; a blank tier row is dropped, rates go back to minor units. */
export const walletInputOf = (draft: WalletDraft, currency: string): WalletInput => ({
  ...draft,
  tiers: draft.tiers
    .map((tier) => ({ ...tier, name: tier.name.trim() }))
    .filter((tier) => tier.name),
  expiryMonths: draft.expiryMode === 'rolling' ? draft.expiryMonths : null,
  // A cleared box reads as null: no wait.
  pendingDays: draft.pendingDays ?? 0,
  currencyRatio: fromAmountInput(draft.currencyRatio, currency),
  pointValue: fromAmountInput(draft.pointValue, currency),
});

export const updateInputOf = (id: string, input: WalletInput): UpdateInput => {
  const { ownerType: _fixed, ...fields } = input;

  return { ...fields, id };
};

/** The form's rules, worded for the member; the API checks them again. */
export const walletRules = (t: (key: string, text: string) => string) =>
  z
    .object({
      name: z.string().trim().min(1, t('name-needed', 'Enter a name')),
      currencyRatio: z
        .string()
        .refine((value) => Number(value) > 0, t('amount-needed', 'Enter an amount above zero')),
      pointValue: z
        .string()
        .refine((value) => Number(value) > 0, t('amount-needed', 'Enter an amount above zero')),
      expiryMode: z.string(),
      expiryMonths: z.number().nullable(),
      resetPeriod: z.string(),
    })
    .refine((draft) => draft.expiryMode !== 'rolling' || (draft.expiryMonths ?? 0) > 0, {
      path: ['expiryMonths'],
      message: t('months-needed', 'Enter how many months points last'),
    })
    .refine((draft) => draft.expiryMode !== 'calendar' || draft.resetPeriod !== 'never', {
      path: ['expiryMode'],
      message: t(
        'calendar-needs-reset',
        'Points can expire at each reset only when the wallet resets',
      ),
    });
