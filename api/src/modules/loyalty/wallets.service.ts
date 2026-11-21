import { randomBytes } from 'node:crypto';
import { ORPCError } from '@orpc/server';
import { and, eq, isNotNull, ne, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { loyaltyLots, loyaltyWallets, type Tier } from '#/db/schema/loyalty.ts';
import { columnsOf, notFound } from '#/modules/shared.ts';
import { checkQualification, qualifyValues, savedThreshold } from './qualify/settings.ts';
import type { Wallet, WalletFields } from './schemas.ts';

export const walletColumns = columnsOf(loyaltyWallets);

const badRequest = (message: string) => new ORPCError('BAD_REQUEST', { message });

const tierKey = () => randomBytes(6).toString('base64url').toLowerCase();

/**
 * Tiers in the order given, lowest first. A tier keeps its key across renames and reorders
 * (accounts hold keys); one left out stays as deprecated, and listing it again by name revives it.
 * With a measure, each listed tier keeps its threshold.
 */
const normalizeTiers = (
  input: WalletFields['tiers'],
  existing: Tier[] = [],
  measured = false,
): Tier[] => {
  const byKey = new Map(existing.map((tier) => [tier.key, tier]));
  const byName = new Map(existing.map((tier) => [tier.name.toLowerCase(), tier]));
  const names = new Set<string>();

  const listed = input.map(({ key, name, threshold }, order) => {
    const lower = name.toLowerCase();

    if (names.has(lower)) throw badRequest(`Tier "${name}" is listed twice`);

    names.add(lower);

    const match = (key ? byKey.get(key) : undefined) ?? byName.get(lower);

    return {
      key: match?.key ?? tierKey(),
      name,
      order,
      ...savedThreshold(threshold, order, measured),
    };
  });

  const kept = new Set(listed.map(({ key }) => key));

  const removed = existing
    .filter(({ key }) => !kept.has(key))
    .map(({ key, name }, index) => ({
      key,
      name,
      order: listed.length + index,
      deprecated: true,
    }));

  return [...listed, ...removed];
};

/** What the time settings must hold together; the form shows the message under its field. */
export const checkTimeSettings = (
  fields: Pick<WalletFields, 'expiryMode' | 'resetPeriod'> & {
    expiryMonths: number | null;
  },
) => {
  if (fields.expiryMode === 'calendar' && fields.resetPeriod === 'never') {
    throw badRequest('Calendar expiry needs a monthly or yearly reset period');
  }

  if (fields.expiryMode === 'rolling' && !fields.expiryMonths) {
    throw badRequest('Rolling expiry needs a number of months');
  }
};

/**
 * The columns a save writes. A changed reset period counts from now: only periods that begin
 * after it reset, so turning a reset on never wipes the period already running.
 */
export const walletValues = (
  fields: WalletFields,
  ownerType: Wallet['ownerType'],
  previous?: Wallet,
) => {
  checkTimeSettings(fields);
  checkQualification(fields);

  if (fields.earnSegmentId && ownerType === 'user') {
    throw badRequest('Only customer and company wallets can limit earning to a segment');
  }

  const periodChanged = fields.resetPeriod !== (previous?.resetPeriod ?? 'never');

  return {
    name: fields.name,
    frozenBlocks: fields.frozenBlocks,
    tiers: normalizeTiers(fields.tiers, previous?.tiers, fields.tierMeasure !== null),
    ...qualifyValues(fields),
    resetPeriod: fields.resetPeriod,
    resetTierTo: fields.resetTierTo,
    resetSince:
      fields.resetPeriod === 'never'
        ? null
        : periodChanged
          ? new Date()
          : (previous?.resetSince ?? null),
    resetLastBoundary: periodChanged ? null : (previous?.resetLastBoundary ?? null),
    expiryMode: fields.expiryMode,
    expiryMonths: fields.expiryMode === 'rolling' ? fields.expiryMonths : null,
    pendingDays: fields.pendingDays,
    currencyRatio: fields.currencyRatio,
    pointValue: fields.pointValue,
    earnSegmentId: fields.earnSegmentId,
    spendRules: fields.spendRules,
  };
};

export const walletFor = async (tx: Tx, id: string) => {
  const [wallet] = await tx
    .select(walletColumns)
    .from(loyaltyWallets)
    .where(eq(loyaltyWallets.id, id));

  if (!wallet) throw notFound('loyalty wallet');

  return wallet;
};

/** A wallet that takes new ledger writes: archived ones keep their history and take none. */
export const activeWallet = async (tx: Tx, id: string) => {
  const wallet = await walletFor(tx, id);

  if (wallet.archivedAt) throw badRequest(`Loyalty wallet "${wallet.name}" is archived`);

  return wallet;
};

/**
 * Open lots follow an expiry change from now on: turning rolling expiry on gives undated lots
 * the full term from today, turning it off clears their dates.
 */
export const retimeLots = async (tx: Tx, wallet: Wallet) => {
  const open = and(eq(loyaltyLots.walletId, wallet.id), ne(loyaltyLots.status, 'closed'));

  if (wallet.expiryMode === 'rolling' && wallet.expiryMonths) {
    await tx
      .update(loyaltyLots)
      .set({
        expiresAt: sql`now() + make_interval(months => ${wallet.expiryMonths})`,
      })
      .where(and(open, sql`${loyaltyLots.expiresAt} is null`));

    return;
  }

  await tx
    .update(loyaltyLots)
    .set({ expiresAt: null })
    .where(and(open, isNotNull(loyaltyLots.expiresAt)));
};

/** A tier's name, or its key when the wallet no longer has it. */
export const tierName = (wallet: Pick<Wallet, 'tiers'>, key: string | null) =>
  key ? (wallet.tiers.find((tier) => tier.key === key)?.name ?? key) : null;
