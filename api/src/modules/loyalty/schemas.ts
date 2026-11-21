import { FilterParam } from '@erxes/plugin-sdk/filter';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import {
  ACCOUNT_STATUSES,
  EXPIRY_MODES,
  FROZEN_BLOCKS,
  loyaltyAccounts,
  loyaltyBalances,
  loyaltyEntries,
  loyaltyPeriodRuns,
  loyaltyTierLogs,
  loyaltyWallets,
  OWNER_TYPES,
  RESET_PERIODS,
  type SpendRules,
  TIER_MEASURES,
  TIER_RESETS,
  TIER_WINDOWS,
  type Tier,
} from '#/db/schema/loyalty.ts';
import { Id, Name } from '#/modules/shared.ts';

const OwnerType = z.enum(OWNER_TYPES);

/** Whose account: core's customer, company or team member. */
export const Owner = z.object({ ownerType: OwnerType, ownerId: Id });

export type Owner = z.infer<typeof Owner>;

const TierRow = z.object({
  key: z.string(),
  name: z.string(),
  order: z.number(),
  deprecated: z.boolean().optional(),
  threshold: z.number().nullable().optional(),
}) satisfies z.ZodType<Tier>;

/**
 * A tier as the form lists it, lowest first; no key is a new tier. `threshold`: what the
 * wallet's measure must reach for it, when tiers follow purchases.
 */
export const TierInput = z.object({
  key: z.string().max(64).optional(),
  name: Name.max(100),
  threshold: z.number().min(0).max(1e13).nullable().default(null),
});

/**
 * How tiers follow what owners buy over time (`qualify/`): the measure, the window it is
 * counted over, the day counting starts and whether a tier may go down. No measure: deal tier
 * rules, a POS and members set tiers instead.
 */
export const QualifySettings = z.object({
  tierMeasure: z.enum(TIER_MEASURES).nullable().default(null),
  tierWindow: z.enum(TIER_WINDOWS).default('lifetime'),
  tierWindowMonths: z.int().min(1).max(120).nullable().default(null),
  tierCountsFrom: z.coerce.date().nullable().default(null),
  tierOnlyUp: z.boolean().default(false),
});

export type QualifySettings = z.infer<typeof QualifySettings>;

/** A wallet's time settings, which the period preview takes unsaved. */
export const TimeSettings = z.object({
  resetPeriod: z.enum(RESET_PERIODS).default('never'),
  resetTierTo: z.enum(TIER_RESETS).default('keep'),
  expiryMode: z.enum(EXPIRY_MODES).default('none'),
  expiryMonths: z.int().min(1).max(120).nullable().default(null),
  pendingDays: z.int().min(0).max(3650).default(0),
});

const Money = z.int().positive().max(1e12);

/** Limits on paying with the wallet's points; none set: any amount up to the balance. */
const SpendRulesInput = z
  .object({
    minBalance: z.number().min(0).max(1e12).nullable().default(null),
    maxShare: z
      .number()
      .min(0)
      .max(100, 'Points can pay at most 100% of a sale')
      .nullable()
      .default(null),
    step: z.number().positive().max(1e9).nullable().default(null),
  })
  .default({ minBalance: null, maxShare: null, step: null }) satisfies z.ZodType<SpendRules>;

const WalletFields = TimeSettings.extend({
  ...QualifySettings.shape,
  name: Name,
  frozenBlocks: z.enum(FROZEN_BLOCKS).default('spending'),
  tiers: z.array(TierInput).max(50).default([]),
  currencyRatio: Money,
  pointValue: Money,
  earnSegmentId: Id.nullable().default(null),
  spendRules: SpendRulesInput,
});

export type WalletFields = z.infer<typeof WalletFields>;

export const CreateWallet = WalletFields.extend({ ownerType: OwnerType });

/** A wallet's owner type never changes: its balances belong to those owners. */
export const UpdateWallet = WalletFields.extend({ id: Id });

export const Wallet = createSelectSchema(loyaltyWallets, {
  tiers: z.array(TierRow),
  spendRules: SpendRulesInput,
}).omit({ orgId: true });

export type Wallet = z.infer<typeof Wallet>;

export const Account = createSelectSchema(loyaltyAccounts).omit({ orgId: true });

export type Account = z.infer<typeof Account>;

/** One wallet's balance as the account shows it, with the wallet's name and the tier's. */
const AccountBalance = createSelectSchema(loyaltyBalances)
  .omit({ orgId: true, accountId: true, createdAt: true })
  .extend({
    walletName: z.string(),
    archived: z.boolean(),
    tierName: z.string().nullable(),
    /** Points that lapse within 30 days, and the first date they do. */
    expiringSoon: z.number(),
    expiringAt: z.date().nullable(),
  });

export const AccountDetail = Account.extend({ balances: z.array(AccountBalance) });

export const AccountRow = Account.extend({
  /** Each wallet's balance: `walletId`, `balance`, `pending`, `tier`. */
  balances: z.array(
    z.object({
      walletId: z.string(),
      balance: z.number(),
      pending: z.number(),
      tier: z.string().nullable(),
    }),
  ),
});

export const AccountFilters = z.object({
  /** A ten-digit account number, or text core matches against owners' names and contacts. */
  search: z.string().trim().max(200).optional(),
  filter: FilterParam.optional(),
  ownerType: OwnerType.optional(),
  status: z.enum(ACCOUNT_STATUSES).optional(),
});

export const Entry = createSelectSchema(loyaltyEntries, {
  breakdown: z.array(z.unknown()).nullable(),
}).omit({ orgId: true });

export type Entry = z.infer<typeof Entry>;

export const TierLog = createSelectSchema(loyaltyTierLogs).omit({ orgId: true });

export const PeriodRun = createSelectSchema(loyaltyPeriodRuns).omit({ orgId: true });

/** A member's own change: points in or out of one owner's wallet, with why. */
export const Adjust = Owner.extend({
  walletId: Id,
  points: z
    .number()
    .refine((value) => value !== 0, 'Points must not be zero')
    .refine((value) => Math.abs(value) <= 1e9),
  description: z.string().trim().min(1).max(500),
});
