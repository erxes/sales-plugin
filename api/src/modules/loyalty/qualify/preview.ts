import { and, asc, eq, isNotNull, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '#/config.ts';
import type { Tx } from '#/db/client.ts';
import {
  loyaltyBalances,
  loyaltyWallets,
  OWNER_TYPES,
  TIER_MEASURES,
  TIER_WINDOWS,
} from '#/db/schema/loyalty.ts';
import { Id } from '#/modules/shared.ts';
import { accountFor } from '../accounts.service.ts';
import { QualifySettings, TierInput, type Wallet } from '../schemas.ts';
import { walletColumns, walletFor } from '../wallets.service.ts';
import {
  holdings,
  isQualified,
  liveTiers,
  type Qualified,
  type QualifiedWallet,
  rankOf,
  targetTier,
  tierFor,
} from './apply.ts';
import { measureOwners, ownersAfter } from './measures.ts';
import { checkThresholds } from './settings.ts';
import { NOTHING, type TierWindow, tierWindow, valueOf } from './window.ts';

// What the qualification settings mean before they are saved, and how far an account is from
// its next tier. Both read through the same code the passes write with, so neither can
// disagree with what a pass does.

/** Owners a preview counts; past this it says it counted a part. */
const PREVIEW_LIMIT = 5000;

const PREVIEW_BATCH = 500;

export const TierPreviewInput = QualifySettings.extend({
  /** The saved wallet, whose accounts and earnings count; none for a new one. */
  walletId: Id.optional(),
  /** A new wallet's owners; a saved one keeps its own. */
  ownerType: z.enum(OWNER_TYPES),
  tierMeasure: z.enum(TIER_MEASURES),
  tiers: z.array(TierInput).min(1).max(50),
});

type PreviewInput = z.infer<typeof TierPreviewInput>;

const Dates = z.object({ from: z.date().nullable(), to: z.date().nullable() });

/** The window's dates: what counts now, and last year for a calendar year. */
const WindowDates = z.object({ current: Dates, previous: Dates.nullable() });

export const TierPreview = z.object({
  timeZone: z.string(),
  window: WindowDates,
  /** Owners in each tier given, in its order. */
  tiers: z.array(z.number()),
  /** Owners the measure gives no tier. */
  untiered: z.number(),
  /** Owners counted. */
  total: z.number(),
  /** Counted from the first `total` owners only. */
  sampled: z.boolean(),
});

/** The settings as a wallet; a new tier gets a stand-in key. */
const draftWallet = (input: PreviewInput, saved: Wallet | null) =>
  ({
    ...input,
    id: saved?.id ?? '',
    ownerType: saved?.ownerType ?? input.ownerType,
    tiers: input.tiers.map((tier, order) => ({
      key: tier.key ?? `new-${order}`,
      name: tier.name,
      order,
      threshold: tier.threshold ?? (order === 0 ? 0 : null),
    })),
  }) satisfies Qualified;

/** Counts the owners after `after` into `counts` by the tier each would hold, page by page. */
const countFrom = async (
  tx: Tx,
  draft: { wallet: Qualified; window: TierWindow },
  counts: Map<string | null, number>,
  after: string | null = null,
  seen = 0,
): Promise<{ total: number; sampled: boolean }> => {
  const { wallet, window } = draft;
  const ownerIds = await ownersAfter(tx, wallet, after, PREVIEW_BATCH);
  const reached = await measureOwners(tx, wallet, window, ownerIds);
  const held = await holdings(tx, wallet, ownerIds);

  for (const ownerId of ownerIds) {
    const holder = held.get(ownerId);
    const holding = holder?.tier ?? null;
    const value = valueOf(reached.get(ownerId) ?? NOTHING);
    const tier = holder?.closed ? holding : targetTier(wallet, value, holding, Boolean(holder));

    counts.set(tier ?? null, (counts.get(tier ?? null) ?? 0) + 1);
  }

  const total = seen + ownerIds.length;
  const full = ownerIds.length >= PREVIEW_BATCH;

  if (!full || total >= PREVIEW_LIMIT) return { total, sampled: full };

  return countFrom(tx, draft, counts, ownerIds.at(-1) ?? null, total);
};

/** How many owners each tier would hold now under the settings given, saved or not. */
export const previewTiers = async (tx: Tx, input: PreviewInput) => {
  checkThresholds(input);

  const saved = input.walletId ? await walletFor(tx, input.walletId) : null;
  const wallet = draftWallet(input, saved);
  const window = tierWindow(wallet);
  const counts = new Map<string | null, number>();
  const { total, sampled } = await countFrom(tx, { wallet, window }, counts);
  const tiers = wallet.tiers.map((tier) => counts.get(tier.key) ?? 0);

  return {
    timeZone: config.timeZone,
    window,
    tiers,
    untiered: total - tiers.reduce((sum, count) => sum + count, 0),
    total,
    sampled,
  };
};

export const TierProgress = z.array(
  z.object({
    walletId: z.string(),
    walletName: z.string(),
    measure: z.enum(TIER_MEASURES),
    tierWindow: z.enum(TIER_WINDOWS),
    tierWindowMonths: z.number().nullable(),
    window: WindowDates,
    /** What the tier follows now: this window's measure, or last year's when it was higher. */
    value: z.number(),
    /** This window's measure; for a calendar year, this year's so far. */
    current: z.number(),
    /** Last calendar year's; null for the other windows. */
    previous: z.number().nullable(),
    /** The tier the account holds, and the one the measure gives now. */
    tier: z.string().nullable(),
    reached: z.string().nullable(),
    /** The next tier up and how much more this window needs for it; null at the top. */
    next: z
      .object({
        key: z.string(),
        name: z.string(),
        threshold: z.number(),
        remaining: z.number(),
      })
      .nullable(),
  }),
);

/** Where one account stands in a wallet: its measure, its tier and the next one up. */
const progressIn = async (
  tx: Tx,
  wallet: QualifiedWallet,
  ownerId: string,
  holding: string | null,
) => {
  const window = tierWindow(wallet);
  const reached = (await measureOwners(tx, wallet, window, [ownerId])).get(ownerId) ?? NOTHING;
  const value = valueOf(reached);
  const tier = tierFor(wallet, value);
  const next = liveTiers(wallet)[Math.max(rankOf(wallet, tier), rankOf(wallet, holding)) + 1];

  return {
    walletId: wallet.id,
    walletName: wallet.name,
    measure: wallet.tierMeasure,
    tierWindow: wallet.tierWindow,
    tierWindowMonths: wallet.tierWindowMonths,
    window,
    value,
    current: reached.current,
    previous: window.previous ? reached.previous : null,
    tier: holding,
    reached: tier,
    next: next
      ? {
          key: next.key,
          name: next.name,
          threshold: next.threshold ?? 0,
          remaining: Math.max(0, (next.threshold ?? 0) - reached.current),
        }
      : null,
  };
};

/** The account's progress in each live wallet of its owners whose tiers follow purchases. */
export const tierProgress = async (tx: Tx, accountId: string) => {
  const account = await accountFor(tx, accountId);

  const wallets = await tx
    .select({ ...walletColumns, holding: loyaltyBalances.tier })
    .from(loyaltyWallets)
    .leftJoin(
      loyaltyBalances,
      and(
        eq(loyaltyBalances.walletId, loyaltyWallets.id),
        eq(loyaltyBalances.accountId, account.id),
      ),
    )
    .where(
      and(
        isNull(loyaltyWallets.archivedAt),
        isNotNull(loyaltyWallets.tierMeasure),
        eq(loyaltyWallets.ownerType, account.ownerType),
      ),
    )
    .orderBy(asc(loyaltyWallets.createdAt));

  return Promise.all(
    wallets.flatMap(({ holding, ...wallet }) =>
      isQualified(wallet) ? [progressIn(tx, wallet, account.ownerId, holding)] : [],
    ),
  );
};
