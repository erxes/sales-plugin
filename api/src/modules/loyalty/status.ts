import { and, count, desc, eq, gt, isNull, lte, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '#/config.ts';
import type { Tx } from '#/db/client.ts';
import {
  loyaltyAccounts,
  loyaltyBalances,
  loyaltyLots,
  loyaltyPeriodRuns,
  loyaltyWallets,
  TIER_RESETS,
} from '#/db/schema/loyalty.ts';
import { Id } from '#/modules/shared.ts';
import { lotExpiry, nextPeriodStart, pendingUntil } from './periods.ts';
import { dueBoundary, previewReset } from './reset.ts';
import { PeriodRun, TimeSettings } from './schemas.ts';
import { checkTimeSettings, walletColumns } from './wallets.service.ts';

/** Accounts a preview walks through; beyond this it says it looked at a part. */
const PREVIEW_LIMIT = 2000;

const SHOWN_RUNS = 30;

export const PreviewInput = TimeSettings.extend({ walletId: Id.optional() });

export const PeriodPreview = z.object({
  timeZone: z.string(),
  nextReset: z.date().nullable(),
  /** Purchases from then on would be spendable only after the reset: they earn nothing. */
  noEarnFrom: z.date().nullable(),
  earnedNowExpiresAt: z.date().nullable(),
  pendingUntil: z.date().nullable(),
  tierTo: z.enum(TIER_RESETS).nullable(),
  impact: z
    .object({
      accounts: z.number(),
      pointsCleared: z.number(),
      pointsKept: z.number(),
      tierChanges: z.array(
        z.object({ from: z.string().nullable(), to: z.string().nullable(), accounts: z.number() }),
      ),
      total: z.number(),
      sampled: z.boolean(),
    })
    .nullable(),
});

/**
 * A wallet's time settings in dates rather than option names, and what its next reset would do
 * to the accounts holding it, from the reset's own code writing nothing, so the preview and the
 * run cannot disagree.
 */
export const periodPreview = async (tx: Tx, orgId: string, input: z.infer<typeof PreviewInput>) => {
  checkTimeSettings(input);

  const now = new Date();
  const period = input.resetPeriod;
  const nextReset = period === 'never' ? null : nextPeriodStart(now, period);
  const pendingDays = input.pendingDays;

  const [saved] = input.walletId
    ? await tx
        .select(walletColumns)
        .from(loyaltyWallets)
        .where(eq(loyaltyWallets.id, input.walletId))
    : [];

  const impact =
    saved && nextReset
      ? {
          ...(await previewReset(tx, orgId, { ...saved, ...input }, nextReset, PREVIEW_LIMIT)),
          total: await accountsIn(tx, saved.id),
        }
      : null;

  return {
    timeZone: config.timeZone,
    nextReset,
    noEarnFrom:
      input.expiryMode === 'calendar' && nextReset && pendingDays
        ? new Date(nextReset.getTime() - pendingDays * 24 * 60 * 60 * 1000)
        : null,
    earnedNowExpiresAt: input.expiryMode === 'calendar' ? nextReset : lotExpiry(input, now),
    pendingUntil: pendingUntil(input, now),
    tierTo: period === 'never' ? null : input.resetTierTo,
    impact: impact && { ...impact, sampled: impact.total > PREVIEW_LIMIT },
  };
};

const accountsIn = async (tx: Tx, walletId: string) => {
  const [row] = await tx
    .select({ total: count() })
    .from(loyaltyBalances)
    .innerJoin(loyaltyAccounts, eq(loyaltyAccounts.id, loyaltyBalances.accountId))
    .where(and(eq(loyaltyBalances.walletId, walletId), ne(loyaltyAccounts.status, 'closed')));

  return row?.total ?? 0;
};

/** The manifest's cron runs at five past every hour. */
const nextRunAt = (now = new Date()) => {
  const next = new Date(now);

  next.setUTCMinutes(5, 0, 0);

  if (next <= now) next.setUTCHours(next.getUTCHours() + 1);

  return next;
};

export const RunStatus = z.object({
  nextRunAt: z.date(),
  timeZone: z.string(),
  releasing: z.number(),
  expiring: z.number(),
  resets: z.array(
    z.object({ walletId: z.string(), name: z.string(), boundary: z.date(), accounts: z.number() }),
  ),
  runs: z.array(PeriodRun),
});

/** When the next run is, what it will do then, and the last runs. */
export const runStatus = async (tx: Tx) => {
  const at = nextRunAt();

  const lotCount = async (where: ReturnType<typeof and>) =>
    (await tx.select({ total: count() }).from(loyaltyLots).where(where))[0]?.total ?? 0;

  const wallets = await tx
    .select(walletColumns)
    .from(loyaltyWallets)
    .where(isNull(loyaltyWallets.archivedAt));

  const resets = await Promise.all(
    wallets.flatMap((wallet) => {
      const boundary = dueBoundary(wallet, at);

      return boundary
        ? [
            tx
              .select({ accounts: count() })
              .from(loyaltyBalances)
              .where(
                and(
                  eq(loyaltyBalances.walletId, wallet.id),
                  sql`(${loyaltyBalances.resetAt} is null or ${loyaltyBalances.resetAt} < ${boundary})`,
                ),
              )
              .then(([row]) => ({
                walletId: wallet.id,
                name: wallet.name,
                boundary,
                accounts: row?.accounts ?? 0,
              })),
          ]
        : [];
    }),
  );

  return {
    nextRunAt: at,
    timeZone: config.timeZone,
    releasing: await lotCount(
      and(eq(loyaltyLots.status, 'pending'), lte(loyaltyLots.availableAt, at)),
    ),
    expiring: await lotCount(
      and(
        eq(loyaltyLots.status, 'available'),
        gt(loyaltyLots.remaining, 0),
        lte(loyaltyLots.expiresAt, at),
      ),
    ),
    resets,
    runs: await tx
      .select()
      .from(loyaltyPeriodRuns)
      .orderBy(desc(loyaltyPeriodRuns.startedAt))
      .limit(SHOWN_RUNS),
  };
};
