import type { Client } from '@sales/api';
import { fromAmountInput, toAmountInput } from 'erxes-ui';
import { z } from 'zod';
import type { LoyaltyWallet, WalletInput } from '~/lib/types.ts';

type UpdateInput = Parameters<Client['loyaltyWallets']['update']>[0];

/** How members reach tiers: by rules and by hand (no measure), or by what they bought. */
type Qualify = Pick<
  LoyaltyWallet,
  'tierMeasure' | 'tierWindow' | 'tierWindowMonths' | 'tierCountsFrom' | 'tierOnlyUp'
>;

type Measure = NonNullable<Qualify['tierMeasure']>;

/**
 * The form: the rates as typed amounts, tiers lowest first without the retired ones, each
 * with its threshold as typed.
 */
export type WalletDraft = Omit<
  WalletInput,
  'currencyRatio' | 'pointValue' | 'tiers' | 'spendRules' | keyof Qualify
> &
  Qualify & {
    currencyRatio: string;
    pointValue: string;
    tiers: { key?: string; name: string; threshold: string }[];
    spendRules: NonNullable<WalletInput['spendRules']>;
  };

/** The tab of the wallet's page each field is on. */
export const WALLET_FIELD_TABS: Record<keyof WalletDraft, 'general' | 'points' | 'tiers' | 'time'> =
  {
    name: 'general',
    ownerType: 'general',
    frozenBlocks: 'general',
    earnSegmentId: 'general',
    currencyRatio: 'points',
    pointValue: 'points',
    spendRules: 'points',
    tiers: 'tiers',
    tierMeasure: 'tiers',
    tierWindow: 'tiers',
    tierWindowMonths: 'tiers',
    tierCountsFrom: 'tiers',
    tierOnlyUp: 'tiers',
    resetPeriod: 'time',
    resetTierTo: 'time',
    expiryMode: 'time',
    expiryMonths: 'time',
    pendingDays: 'time',
  };

/** A saved threshold as typed: money spent as an amount, points and purchases as they are. */
const thresholdText = (
  threshold: number | null | undefined,
  measure: Measure,
  currency: string,
) => {
  if (threshold === null || threshold === undefined) return '';

  return measure === 'spent' ? toAmountInput(threshold, currency) : String(threshold);
};

/** A typed threshold as saved; blank for none. */
const thresholdOf = (text: string, measure: Measure, currency: string) => {
  if (!text.trim()) return null;

  return measure === 'spent' ? fromAmountInput(text, currency) : Number(text);
};

/** The tiers the API takes: blank rows dropped, thresholds saved only when tiers follow a measure. */
export const tiersInputOf = (
  draft: Pick<WalletDraft, 'tiers' | 'tierMeasure'>,
  currency: string,
) => {
  const measure = draft.tierMeasure;

  return draft.tiers
    .map(({ key, name, threshold }) => ({
      key,
      name: name.trim(),
      threshold: measure ? thresholdOf(threshold, measure, currency) : null,
    }))
    .filter((tier) => tier.name);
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
    .map(({ key, name, threshold }) => ({
      key,
      name,
      threshold: wallet?.tierMeasure ? thresholdText(threshold, wallet.tierMeasure, currency) : '',
    })),
  tierMeasure: wallet?.tierMeasure ?? null,
  tierWindow: wallet?.tierWindow ?? 'lifetime',
  tierWindowMonths: wallet?.tierWindowMonths ?? null,
  tierCountsFrom: wallet?.tierCountsFrom ?? null,
  tierOnlyUp: wallet?.tierOnlyUp ?? false,
  resetPeriod: wallet?.resetPeriod ?? 'never',
  resetTierTo: wallet?.resetTierTo ?? 'keep',
  expiryMode: wallet?.expiryMode ?? 'none',
  expiryMonths: wallet?.expiryMonths ?? null,
  pendingDays: wallet?.pendingDays ?? 0,
  currencyRatio: wallet ? toAmountInput(wallet.currencyRatio, currency) : '',
  pointValue: wallet ? toAmountInput(wallet.pointValue, currency) : '',
  earnSegmentId: wallet?.earnSegmentId ?? null,
  spendRules: wallet?.spendRules ?? { minBalance: null, maxShare: null, step: null },
});

/** What the API takes; a blank tier row is dropped, rates go back to minor units. */
export const walletInputOf = (draft: WalletDraft, currency: string): WalletInput => ({
  ...draft,
  tiers: tiersInputOf(draft, currency),
  // Tiers that follow purchases stay as they are at a reset: the measure moves them.
  resetTierTo: draft.tierMeasure ? 'keep' : draft.resetTierTo,
  tierWindowMonths:
    draft.tierMeasure && draft.tierWindow === 'rolling' ? draft.tierWindowMonths : null,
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

/**
 * The rows whose typed threshold doesn't rise above the tier before it. Rows without a name
 * are dropped at save, so they don't count; the lowest tier's blank is 0, which everyone reaches.
 */
const badThresholds = (tiers: { name: string; threshold: string }[]) => {
  const rows = tiers.flatMap((tier, index) =>
    tier.name.trim() ? [{ index, text: tier.threshold.trim() }] : [],
  );

  return rows
    .map((row, rank) => ({ ...row, lowest: rank === 0, below: rows[rank - 1]?.text }))
    .filter((row) =>
      row.lowest ? !(Number(row.text) >= 0) : !row.text || !(Number(row.text) > Number(row.below)),
    );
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
      tierMeasure: z.string().nullable(),
      tierWindow: z.string(),
      tierWindowMonths: z.number().nullable(),
      tiers: z.array(z.object({ name: z.string(), threshold: z.string() })),
    })
    .refine(
      (draft) =>
        !draft.tierMeasure ||
        draft.tierWindow !== 'rolling' ||
        ((draft.tierWindowMonths ?? 0) >= 1 && (draft.tierWindowMonths ?? 0) <= 120),
      { path: ['tierWindowMonths'], message: t('tier-months-needed', 'Enter 1 to 120 months') },
    )
    .refine((draft) => !draft.tierMeasure || draft.tiers.some((tier) => tier.name.trim()), {
      path: ['tiers'],
      message: t('tiers-needed', 'Add the tiers members reach'),
    })
    .superRefine((draft, context) => {
      if (!draft.tierMeasure) return;

      for (const { index, lowest } of badThresholds(draft.tiers)) {
        context.addIssue({
          code: 'custom',
          path: ['tiers', index, 'threshold'],
          message: lowest
            ? t('threshold-negative', 'Enter 0 or more')
            : t('threshold-rising', 'Enter more than the tier before it'),
        });
      }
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
