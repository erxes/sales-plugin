import { ORPCError } from '@orpc/server';
import { and, count, eq, gte, inArray, isNull, ne } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import type { Tx } from '#/db/client.ts';
import {
  type VOUCHER_SOURCES,
  voucherCampaigns,
  vouchers,
  voucherUses,
} from '#/db/schema/vouchers.ts';
import { notFound } from '#/modules/shared.ts';
import { queueRefund } from '../buying.ts';
import { periodStart } from '../periods.ts';
import { type Actor, record } from './history.ts';
import {
  addValidity,
  type Campaign,
  expiresAt,
  type Holder,
  notIssuing,
  termsOf,
  type Voucher,
} from './terms.ts';

// A voucher's own life: given to an owner within its campaign's limits, then cancelled, marked
// used or extended by hand. What a sale does with it is in `sales.ts`. Every change locks the
// voucher and moves it only from the status it was read in, so two requests never both take it.

export const refuse = (message: string) => new ORPCError('BAD_REQUEST', { message });

/** Another request moved the voucher between reading and changing it. */
const changedMeanwhile = () =>
  new ORPCError('CONFLICT', { message: 'The voucher changed meanwhile; try again' });

/** The voucher and its campaign, or NOT_FOUND; `lock` holds the voucher until the transaction ends. */
export const voucherOf = async (tx: Tx, id: string, lock = false) => {
  const query = tx
    .select({ voucher: vouchers, campaign: voucherCampaigns })
    .from(vouchers)
    .innerJoin(voucherCampaigns, eq(voucherCampaigns.id, vouchers.campaignId))
    .where(eq(vouchers.id, id));

  const [found] = await (lock ? query.for('update', { of: vouchers }) : query);

  if (!found) throw notFound('voucher');

  return found;
};

const ownerKey = (owner: Holder) => `${owner.ownerType}:${owner.ownerId}`;

const PERIODS = { year: 'yearly', month: 'monthly' } as const;

const PERIOD_WORDS = { campaign: '', year: ' this year', month: ' this month' } as const;

/**
 * The owners the campaign may still give a voucher, and those at its limit with why. Only the
 * period's vouchers count, and never a cancelled one.
 */
const withinLimit = async (tx: Tx, campaign: Campaign, owners: Holder[], now: Date) => {
  const limit = campaign.ownerLimit;

  if (limit === null) return { allowed: owners, refused: [] };

  const period = campaign.ownerLimitPeriod;
  const since = period === 'campaign' ? null : periodStart(now, PERIODS[period]);

  const rows = await tx
    .select({ ownerType: vouchers.ownerType, ownerId: vouchers.ownerId, given: count() })
    .from(vouchers)
    .where(
      and(
        eq(vouchers.campaignId, campaign.id),
        ne(vouchers.status, 'cancelled'),
        inArray(
          vouchers.ownerId,
          owners.map((owner) => owner.ownerId),
        ),
        since ? gte(vouchers.createdAt, since) : undefined,
      ),
    )
    .groupBy(vouchers.ownerType, vouchers.ownerId);

  const given = new Map(rows.map((row) => [ownerKey(row), row.given]));
  const atLimit = (owner: Holder) => (given.get(ownerKey(owner)) ?? 0) >= limit;
  const reason = `Already got ${limit} ${limit === 1 ? 'voucher' : 'vouchers'} of this campaign${PERIOD_WORDS[period]}`;

  return {
    allowed: owners.filter((owner) => !atLimit(owner)),
    refused: owners.filter(atLimit).map((owner) => ({ ...owner, reason })),
  };
};

/** The voucher's own end: the issuer's, else its campaign's validity from now; null: none. */
const endOf = (campaign: Campaign, given: Date | null, now: Date) => {
  if (!given) {
    return campaign.validityCount
      ? addValidity(now, campaign.validityCount, campaign.validityUnit)
      : null;
  }

  if (given <= now) throw refuse('A voucher must end in the future');

  if (campaign.finishDateOfUse && given > campaign.finishDateOfUse) {
    throw refuse(`No voucher of ${campaign.title} works past its finish date of use`);
  }

  return given;
};

/** How a voucher came to its owners, and who gave it. */
export interface Issue {
  /** The member, or `plugin:<name>`. */
  by: Actor;
  source: (typeof VOUCHER_SOURCES)[number];
  /** The assignment, automation run, or core's entry of the points that bought it. */
  sourceId?: string | null;
  /** One owner's voucher id, known before it is given: points that buy it name it in core first. */
  id?: string;
  /** Its own end; none: the campaign's validity from now, else the campaign's dates. */
  endsAt?: Date | null;
}

/**
 * Gives each owner one voucher of the campaign, with the campaign's terms kept on it. Owners at
 * the campaign's limit get none and are refused with why. Refuses a campaign that isn't issuing.
 * The campaign stays locked until the transaction ends, so issues side by side can't pass its
 * owner limit together.
 */
export const issueVouchers = async (
  tx: Tx,
  orgId: string,
  campaign: Pick<Campaign, 'id'>,
  owners: Holder[],
  via: Issue,
) => {
  const now = new Date();

  const [locked] = await tx
    .select()
    .from(voucherCampaigns)
    .where(eq(voucherCampaigns.id, campaign.id))
    .for('update');

  if (!locked) throw notFound('voucher campaign');

  const why = notIssuing(locked, now);

  if (why) throw refuse(why);

  const endsAt = endOf(locked, via.endsAt ?? null, now);
  const distinct = [...new Map(owners.map((owner) => [ownerKey(owner), owner])).values()];
  const { allowed, refused } = await withinLimit(tx, locked, distinct, now);

  if (!allowed.length) return { issued: [], refused };

  // Stamped with the API's clock, which cuts the owner limit's periods.
  const issued = await tx
    .insert(vouchers)
    .values(
      allowed.map((owner) => ({
        ...(via.id && { id: via.id }),
        orgId,
        campaignId: locked.id,
        ownerType: owner.ownerType,
        ownerId: owner.ownerId,
        ...termsOf(locked),
        endsAt,
        source: via.source,
        sourceId: via.sourceId ?? null,
        createdBy: via.by.userId,
        createdAt: now,
      })),
    )
    .returning();

  await record(
    tx,
    issued.map((voucher) => ({ voucher, campaign: locked, action: 'issued', by: via.by })),
  );

  return { issued, refused };
};

const STATE_WORDS = {
  new: 'unused',
  held: 'held by a sale',
  used: 'used',
  cancelled: 'cancelled',
} as const;

/** Refuses changing by hand a voucher that isn't new, or a bonus one giving units on an open sale. */
const assertUnused = async (tx: Tx, voucher: Voucher, doing: string) => {
  if (voucher.status !== 'new') {
    throw refuse(
      `This voucher is ${STATE_WORDS[voucher.status]}: only an unused one can be ${doing}`,
    );
  }

  const [open] = await tx
    .select({ id: voucherUses.id })
    .from(voucherUses)
    .where(and(eq(voucherUses.voucherId, voucher.id), isNull(voucherUses.redeemedAt)))
    .limit(1);

  if (open) {
    throw refuse(
      `This voucher gives free units on an open sale: it can be ${doing} once that's done`,
    );
  }
};

/** Moves the voucher from `from` with `changes`, or CONFLICT if it moved since it was read. */
export const moveVoucher = async (
  tx: Tx,
  voucher: Voucher,
  from: Voucher['status'][],
  changes: PgUpdateSetSource<typeof vouchers>,
) => {
  const [moved] = await tx
    .update(vouchers)
    .set(changes)
    .where(and(eq(vouchers.id, voucher.id), inArray(vouchers.status, from)))
    .returning();

  if (!moved) throw changedMeanwhile();

  return moved;
};

/**
 * Cancels an unused voucher, saying why: it can no longer be used, and no longer counts to a
 * limit. Points that bought it go back to its owner (a job, so core being away loses nothing).
 */
export const cancelVoucher = async (
  tx: Tx,
  input: { voucherId: string; reason: string; by: Actor },
) => {
  const reason = input.reason.trim();

  if (!reason) throw refuse('Say why the voucher is cancelled');

  const { voucher, campaign } = await voucherOf(tx, input.voucherId, true);

  await assertUnused(tx, voucher, 'cancelled');

  const cancelled = await moveVoucher(tx, voucher, ['new'], {
    status: 'cancelled',
    cancelledAt: new Date(),
    cancelledBy: input.by.userId,
    cancelReason: reason,
  });

  await record(tx, [
    { voucher: cancelled, campaign, action: 'cancelled', by: input.by, note: reason },
  ]);

  if (cancelled.source === 'purchase') await queueBoughtRefund(tx, cancelled, reason);

  return cancelled;
};

/** Queues the refund of the points that bought a voucher no longer held. */
export const queueBoughtRefund = (
  tx: Tx,
  voucher: Pick<Voucher, 'id' | 'orgId' | 'ownerType' | 'ownerId'>,
  why: string,
) =>
  queueRefund(tx, voucher.orgId, {
    ownerType: voucher.ownerType,
    ownerId: voucher.ownerId,
    targetType: 'voucher',
    targetId: voucher.id,
    reason: `Voucher given back: ${why}`.slice(0, 500),
  });

/** Marks an unused voucher used outside sales, saying where. */
export const markVoucherUsed = async (
  tx: Tx,
  input: { voucherId: string; note: string; by: Actor },
) => {
  const note = input.note.trim();

  if (!note) throw refuse('Say where the voucher was used');

  const { voucher, campaign } = await voucherOf(tx, input.voucherId, true);

  await assertUnused(tx, voucher, 'marked used');

  if (voucher.bonusUsed > 0) {
    throw refuse('Sales took some of this voucher’s free units: cancel it instead');
  }

  const used = await moveVoucher(tx, voucher, ['new'], { status: 'used', usedAt: new Date() });

  await record(tx, [{ voucher: used, campaign, action: 'marked_used', by: input.by, note }]);

  return used;
};

/**
 * Moves an unused or held voucher's end later, to a date in the future and never past its
 * campaign's finish date of use. An expired one works again.
 */
export const extendVoucher = async (
  tx: Tx,
  input: { voucherId: string; endsAt: Date; by: Actor },
) => {
  const { voucher, campaign } = await voucherOf(tx, input.voucherId, true);

  if (voucher.status !== 'new' && voucher.status !== 'held') {
    throw refuse(
      `This voucher is ${STATE_WORDS[voucher.status]}: only an unused one can be extended`,
    );
  }

  const current = expiresAt(voucher, campaign);

  if (!current) throw refuse('This voucher never expires');

  if (campaign.finishDateOfUse && input.endsAt > campaign.finishDateOfUse) {
    throw refuse(`No voucher of ${campaign.title} works past its finish date of use`);
  }

  if (input.endsAt <= current) throw refuse('The new end must be after the current one');

  if (input.endsAt <= new Date()) throw refuse('The new end must be in the future');

  const extended = await moveVoucher(tx, voucher, ['new', 'held'], { endsAt: input.endsAt });

  await record(tx, [
    {
      voucher: extended,
      campaign,
      action: 'extended',
      by: input.by,
      note: input.endsAt.toISOString(),
    },
  ]);

  return extended;
};
