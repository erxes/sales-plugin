import { randomInt } from 'node:crypto';
import { ORPCError } from '@orpc/server';
import { and, eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { loyaltyAccounts, loyaltyBalances } from '#/db/schema/loyalty.ts';
import { columnsOf, notFound } from '#/modules/shared.ts';
import type { Owner } from './schemas.ts';

export const accountColumns = columnsOf(loyaltyAccounts);

const balanceColumns = columnsOf(loyaltyBalances);

/** Ten random digits; the first may be 0, as on a card. */
const accountNumber = () => String(randomInt(0, 10_000_000_000)).padStart(10, '0');

const ofOwner = (owner: Owner) =>
  and(eq(loyaltyAccounts.ownerType, owner.ownerType), eq(loyaltyAccounts.ownerId, owner.ownerId));

/** The owner's account, or undefined until anything was written for them. */
export const ownerAccount = async (tx: Tx, owner: Owner) => {
  const [account] = await tx.select(accountColumns).from(loyaltyAccounts).where(ofOwner(owner));

  return account;
};

export const accountFor = async (tx: Tx, id: string) => {
  const [account] = await tx
    .select(accountColumns)
    .from(loyaltyAccounts)
    .where(eq(loyaltyAccounts.id, id));

  if (!account) throw notFound('loyalty account');

  return account;
};

const MAX_NUMBER_TRIES = 5;

/**
 * The owner's account, opened with a fresh number the first time. A concurrent opening for the
 * same owner wins and is read back; a number that collides is drawn again.
 */
export const ensureAccount = async (
  tx: Tx,
  orgId: string,
  owner: Owner,
  tries = MAX_NUMBER_TRIES,
): Promise<NonNullable<Awaited<ReturnType<typeof ownerAccount>>>> => {
  const existing = await ownerAccount(tx, owner);

  if (existing) return existing;

  if (!tries) throw new ORPCError('CONFLICT', { message: 'Could not open a loyalty account' });

  const [opened] = await tx
    .insert(loyaltyAccounts)
    .values({ orgId, ...owner, number: accountNumber() })
    .onConflictDoNothing()
    .returning(accountColumns);

  return opened ?? ensureAccount(tx, orgId, owner, tries - 1);
};

/**
 * The account's balance in the wallet, made at zero the first time and locked to this
 * transaction: every change to one balance, and to its lots, happens one at a time.
 */
export const lockBalance = async (tx: Tx, orgId: string, accountId: string, walletId: string) => {
  await tx.insert(loyaltyBalances).values({ orgId, accountId, walletId }).onConflictDoNothing();

  const [balance] = await tx
    .select(balanceColumns)
    .from(loyaltyBalances)
    .where(and(eq(loyaltyBalances.accountId, accountId), eq(loyaltyBalances.walletId, walletId)))
    .for('update');

  if (!balance) throw notFound('loyalty balance');

  return balance;
};

export type LoyaltyAccount = Awaited<ReturnType<typeof accountFor>>;
