import { and, eq, inArray } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { loyaltyAccounts, loyaltyBalances } from '#/db/schema/loyalty.ts';
import { ensureAccount, lockBalance } from '../accounts.service.ts';
import type { Via } from '../events.ts';
import type { Owner, Wallet } from '../schemas.ts';
import { setAccountTier, type TierVia } from '../tiers.ts';
import type { Measured } from './measures.ts';
import { reasonOf } from './reason.ts';
import { NOTHING, type Reached, type TierWindow, valueOf } from './window.ts';

// Which tier a measure gives, and the move through the tiers' single write path
// (`setAccountTier`), so the tier log keeps who moved it and why.

/** A wallet's tiers as the qualification reads them. */
export type Qualified = Measured &
  Pick<Wallet, 'tiers' | 'tierWindow' | 'tierWindowMonths' | 'tierCountsFrom' | 'tierOnlyUp'>;

/** A saved wallet whose tiers follow a measure. */
export type QualifiedWallet = Wallet & Qualified;

export const isQualified = (wallet: Wallet): wallet is QualifiedWallet =>
  wallet.tierMeasure !== null;

/** The live tiers, lowest first. */
export const liveTiers = (wallet: Pick<Wallet, 'tiers'>) =>
  wallet.tiers.filter((tier) => !tier.deprecated).toSorted((a, b) => a.order - b.order);

/** A tier's place among the live ones; no tier, or a retired one, sits below them all. */
export const rankOf = (wallet: Pick<Wallet, 'tiers'>, key: string | null) =>
  liveTiers(wallet).findIndex((tier) => tier.key === key);

/** The highest live tier whose threshold the value reaches; the lowest's blank is 0. */
export const tierFor = (wallet: Pick<Wallet, 'tiers'>, value: number) =>
  liveTiers(wallet).findLast(
    (tier, index) => value >= (tier.threshold ?? (index === 0 ? 0 : Number.POSITIVE_INFINITY)),
  )?.key ?? null;

/**
 * Where requalifying leaves an owner holding `holding`: the tier the value reaches, unless
 * `tierOnlyUp` keeps a higher one. Null clears the tier; undefined leaves an owner without an
 * account alone, as one is opened only for a tier reached by buying.
 */
export const targetTier = (
  wallet: Qualified,
  value: number,
  holding: string | null,
  hasAccount: boolean,
) => {
  const reached = tierFor(wallet, value);

  if (!hasAccount && (reached === null || value <= 0)) return undefined;

  const lower = reached === null || rankOf(wallet, reached) < rankOf(wallet, holding);

  return wallet.tierOnlyUp && holding !== null && lower ? holding : reached;
};

/** The owners' open accounts and the tier each holds in the wallet. */
export const holdings = async (tx: Tx, wallet: Measured, ownerIds: string[]) => {
  if (!ownerIds.length) return new Map<string, { closed: boolean; tier: string | null }>();

  const rows = await tx
    .select({
      ownerId: loyaltyAccounts.ownerId,
      status: loyaltyAccounts.status,
      tier: loyaltyBalances.tier,
    })
    .from(loyaltyAccounts)
    .leftJoin(
      loyaltyBalances,
      and(
        eq(loyaltyBalances.accountId, loyaltyAccounts.id),
        eq(loyaltyBalances.walletId, wallet.id),
      ),
    )
    .where(
      and(
        eq(loyaltyAccounts.ownerType, wallet.ownerType),
        inArray(loyaltyAccounts.ownerId, ownerIds),
      ),
    );

  return new Map(
    rows.map((row) => [row.ownerId, { closed: row.status === 'closed', tier: row.tier }]),
  );
};

/** One owner whose tier requalifying changes, with what they reached. */
export interface Move {
  owner: Owner;
  reached: Reached;
}

/** The owners whose tier the measure changes, from what they reached and hold now. */
export const movesOf = (
  wallet: Qualified,
  ownerIds: string[],
  reached: Map<string, Reached>,
  held: Awaited<ReturnType<typeof holdings>>,
): Move[] =>
  ownerIds.flatMap((ownerId) => {
    const holder = held.get(ownerId);
    const measure = reached.get(ownerId) ?? NOTHING;
    const holding = holder?.tier ?? null;

    if (holder?.closed) return [];

    const target = targetTier(wallet, valueOf(measure), holding, Boolean(holder));

    return target === undefined || target === holding
      ? []
      : [{ owner: { ownerType: wallet.ownerType, ownerId }, reached: measure }];
  });

/** Who requalified an owner: the member or sale, the wallet, and why. */
export interface QualifyVia {
  via: Via;
  target?: Pick<TierVia, 'targetType' | 'targetId' | 'targetName'>;
  /** Off for a member's recalculation, which moves owners at once, as a reset does. */
  notify: boolean;
}

/**
 * Moves one owner to the tier their measure gives, under their balance's lock: what they hold
 * is read again there, so a sale or a member's change since the batch read is respected.
 */
export const moveOwner = async (
  tx: Tx,
  orgId: string,
  change: { wallet: QualifiedWallet; window: TierWindow; move: Move; by: QualifyVia },
) => {
  const { wallet, window, move, by } = change;
  const account = await ensureAccount(tx, orgId, move.owner);

  if (account.status === 'closed') return false;

  const value = valueOf(move.reached);
  const { tier: holding } = await lockBalance(tx, orgId, account.id, wallet.id);
  const tier = targetTier(wallet, value, holding, true) ?? null;

  if (tier === holding) return false;

  const { changed } = await setAccountTier(tx, orgId, {
    account,
    wallet,
    tier,
    notify: by.notify,
    via: {
      ...by.via,
      ...by.target,
      viaType: 'qualification',
      viaId: wallet.id,
      viaName: reasonOf(wallet, window, move.reached, value),
    },
  });

  return changed;
};
