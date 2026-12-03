import { randomUUID } from 'node:crypto';
import { ORPCError } from '@orpc/server';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { loyaltyEntries } from '#/db/schema/loyalty.ts';
import { publishPoints, type Via, viaColumns } from './events.ts';
import { accountForChange, applyScoreChange, entryColumns, moveBalance } from './ledger.ts';
import { moveLots } from './lots.ts';
import { roundPoints } from './periods.ts';
import type { Entry, Owner } from './schemas.ts';

// Earning and spending for a record (a deal, a POS order): per wallet, owner, campaign, record
// and direction one entry stands. Asking again with the same points changes nothing, so a
// retried call is safe; other points reverse the standing entry and write a replacement while
// the balance moves once, by the difference.

/** Not yet refunded or replaced. */
export const standing = sql`not exists (
  select 1 from ${loyaltyEntries} as refunds
  where refunds.source_entry_id = ${loyaltyEntries.id} and refunds.action = 'refund'
)`;

/** Undoes one entry; points already spent become debt. */
const refundEntry = async (
  tx: Tx,
  orgId: string,
  source: Entry,
  via: Via,
  description: string | null = null,
) => {
  const [done] = await tx
    .select({ id: loyaltyEntries.id })
    .from(loyaltyEntries)
    .where(and(eq(loyaltyEntries.sourceEntryId, source.id), eq(loyaltyEntries.action, 'refund')));

  if (done) throw new ORPCError('CONFLICT', { message: 'These points were already refunded' });

  return applyScoreChange(tx, orgId, {
    walletId: source.walletId,
    owner: { ownerType: source.ownerType, ownerId: source.ownerId },
    action: 'refund',
    points: -source.points,
    via,
    campaignId: source.campaignId,
    targetType: source.targetType,
    targetId: source.targetId,
    sourceEntryId: source.id,
    description,
    preventNegative: false,
  });
};

/** Earning (`add`) or paying with points (`subtract`) for one record. */
export interface TargetChange {
  walletId: string;
  owner: Owner;
  campaignId: string | null;
  targetType: string;
  targetId: string;
  action: 'add' | 'subtract';
  /** How many, zero or more: the sign follows `action`. Zero takes the standing entry back. */
  points: number;
  via: Via;
  breakdown?: unknown[] | null;
  description?: string | null;
}

/** The entry standing for the record in that direction, or undefined. */
export const standingEntry = async (
  tx: Tx,
  change: Pick<
    TargetChange,
    'walletId' | 'owner' | 'campaignId' | 'targetType' | 'targetId' | 'action'
  >,
) => {
  const [entry] = await tx
    .select(entryColumns)
    .from(loyaltyEntries)
    .where(
      and(
        eq(loyaltyEntries.walletId, change.walletId),
        eq(loyaltyEntries.ownerType, change.owner.ownerType),
        eq(loyaltyEntries.ownerId, change.owner.ownerId),
        change.campaignId
          ? eq(loyaltyEntries.campaignId, change.campaignId)
          : isNull(loyaltyEntries.campaignId),
        eq(loyaltyEntries.targetType, change.targetType),
        eq(loyaltyEntries.targetId, change.targetId),
        eq(loyaltyEntries.action, change.action),
        standing,
      ),
    )
    .orderBy(desc(loyaltyEntries.createdAt))
    .limit(1);

  return entry;
};

/** Reverses `current` and writes its replacement with `points`; the balance moves by the difference. */
const replaceEntry = async (
  tx: Tx,
  orgId: string,
  current: Entry,
  change: TargetChange,
  points: number,
) => {
  const difference = roundPoints(points - current.points);

  const { wallet, account } = await accountForChange(tx, orgId, {
    ...change,
    points: difference,
    preventNegative: false,
  });

  const replacementId = randomUUID();
  // Each replacement carries the first earning's date on, so its lots keep those dates.
  const earnedAt = change.action === 'add' ? (current.lotDatesFrom ?? current.createdAt) : null;
  const move = { wallet, account, points: difference, entryId: replacementId, lotId: null };
  const held = { preventNegative: false, purchaseEarn: change.action === 'add' };
  const from = { sourceEntryId: current.id, lotDatesFrom: earnedAt };
  const moved = await moveBalance(tx, orgId, { ...move, ...held, ...from });

  await moveLots(tx, current.id, replacementId);

  const common = {
    orgId,
    accountId: account.id,
    walletId: wallet.id,
    ownerType: current.ownerType,
    ownerId: current.ownerId,
    campaignId: current.campaignId,
    targetType: current.targetType,
    targetId: current.targetId,
    ...viaColumns(change.via),
  };

  // The replacement follows its reversal in the history, never ties with it.
  const reversedAt = new Date();

  const [, replacement] = await tx
    .insert(loyaltyEntries)
    .values([
      {
        ...common,
        action: 'refund' as const,
        points: -current.points,
        balanceBefore: moved.previous,
        sourceEntryId: current.id,
        replacedByEntryId: replacementId,
        description: 'Purchase recalculated',
        createdAt: reversedAt,
      },
      {
        ...common,
        id: replacementId,
        action: change.action,
        points,
        balanceBefore: roundPoints(moved.previous - current.points),
        breakdown: change.breakdown ?? current.breakdown,
        lotDatesFrom: earnedAt,
        description: change.description ?? current.description,
        createdAt: new Date(reversedAt.getTime() + 1),
      },
    ])
    .returning(entryColumns);

  if (!replacement) throw new Error('The replacement entry was not written');

  await publishPoints(tx, account, {
    entryId: replacementId,
    action: change.action,
    walletId: wallet.id,
    walletName: wallet.name,
    change: roundPoints(moved.next - moved.previous),
    points: difference,
    previous: moved.previous,
    next: moved.next,
    createdBy: change.via.createdBy,
    agentKeyId: change.via.agentKeyId,
    targetType: change.targetType,
    targetId: change.targetId,
  });

  return replacement;
};

/**
 * Sets what the record earned or paid with points in the wallet: written the first time,
 * replaced when the amount changes, taken back at zero. Returns the standing entry, or null.
 */
export const settleTarget = async (tx: Tx, orgId: string, change: TargetChange) => {
  const magnitude = roundPoints(change.points);

  if (magnitude < 0) throw new ORPCError('BAD_REQUEST', { message: 'Points must not be negative' });

  const points = change.action === 'add' ? magnitude : -magnitude;
  const current = await standingEntry(tx, change);

  if (!points) {
    if (current) await refundEntry(tx, orgId, current, change.via, 'Purchase no longer earns');

    return null;
  }

  if (!current) {
    const { entry } = await applyScoreChange(tx, orgId, {
      ...change,
      points,
      purchaseEarn: change.action === 'add',
    });

    return entry;
  }

  return current.points === points ? current : replaceEntry(tx, orgId, current, change, points);
};

/**
 * Undoes everything still standing on a record, for one owner or every one: points paid with
 * come back first, so taking back an earning never runs into a balance the payment emptied.
 */
export const refundTarget = async (
  tx: Tx,
  orgId: string,
  target: { targetType: string; targetId: string; owner?: Owner },
  via: Via,
  description = 'Purchase refunded',
) => {
  const entries = await tx
    .select(entryColumns)
    .from(loyaltyEntries)
    .where(
      and(
        eq(loyaltyEntries.targetType, target.targetType),
        eq(loyaltyEntries.targetId, target.targetId),
        target.owner ? eq(loyaltyEntries.ownerType, target.owner.ownerType) : undefined,
        target.owner ? eq(loyaltyEntries.ownerId, target.owner.ownerId) : undefined,
        inArray(loyaltyEntries.action, ['add', 'subtract']),
        standing,
      ),
    )
    .orderBy(sql`${loyaltyEntries.action} = 'subtract' desc`, loyaltyEntries.createdAt);

  // One at a time: each refund locks and moves the balance the next one reads.
  return entries.reduce<Promise<Entry[]>>(
    async (done, entry) => [
      ...(await done),
      (await refundEntry(tx, orgId, entry, via, description)).entry,
    ],
    Promise.resolve([]),
  );
};
