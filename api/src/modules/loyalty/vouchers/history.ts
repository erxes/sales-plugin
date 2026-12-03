import type { PluginMember } from '@erxes/plugin-sdk';
import { inArray } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { publishEvents } from '#/db/core-functions.ts';
import { loyaltyAccounts } from '#/db/schema/loyalty.ts';
import { type VOUCHER_ACTIONS, voucherHistory } from '#/db/schema/vouchers.ts';
import { LOYALTY_EVENTS } from '#/loyalty-manifest.ts';
import { eventsAbout } from '../events.ts';
import { type Campaign, expiresAt, type Voucher, type VoucherTarget } from './terms.ts';

// What each step of a voucher leaves: a history row saying who took it, on which sale and why.
// Giving, using, returning and cancelling one also tell core, on the owner (their loyalty
// account's timeline when they have one) and on the sale, and automations start from them.

type Action = (typeof VOUCHER_ACTIONS)[number];

export type Actor = Pick<PluginMember, 'userId' | 'agentKeyId'>;

/** One step of one voucher, as it is after the step. */
export interface Step {
  voucher: Voucher;
  campaign: Pick<Campaign, 'title' | 'endDate' | 'finishDateOfUse'>;
  action: Action;
  /** The member, or `plugin:<name>` for another plugin's call. */
  by: Actor;
  target?: VoucherTarget;
  note?: string;
  /** The free units a bonus voucher's use took or gave back. */
  quantity?: number;
}

const EVENTS: Partial<Record<Action, string>> = {
  issued: LOYALTY_EVENTS.voucherIssued,
  used: LOYALTY_EVENTS.voucherUsed,
  marked_used: LOYALTY_EVENTS.voucherUsed,
  returned: LOYALTY_EVENTS.voucherReturned,
  cancelled: LOYALTY_EVENTS.voucherCancelled,
};

/** "2 free units". */
export const units = (count: number) => `${count} free ${count === 1 ? 'unit' : 'units'}`;

/** What a bonus voucher's step moved, or the step's own note. */
const noteOf = (step: Step) =>
  step.note ?? (step.voucher.voucherType === 'bonus' && step.quantity ? units(step.quantity) : '');

/** "used voucher Birthday"; a bonus voucher's use names its units. */
const summaryOf = (step: Step) => {
  const voucher = `voucher ${step.campaign.title}`;
  const bonus = step.voucher.voucherType === 'bonus' && step.quantity;

  switch (step.action) {
    case 'issued':
      return `gave ${voucher}`;
    case 'used':
      return bonus ? `used ${noteOf(step)} of ${voucher}` : `used ${voucher}`;
    case 'marked_used':
      return `marked ${voucher} used: ${noteOf(step)}`;
    case 'returned':
      return bonus ? `gave back ${noteOf(step)} of ${voucher}` : `returned ${voucher}`;
    case 'cancelled':
      return `cancelled ${voucher}: ${noteOf(step)}`;
    default:
      return `${step.action} ${voucher}`;
  }
};

const ownerKey = (row: { ownerType: string; ownerId: string }) => `${row.ownerType}:${row.ownerId}`;

/** The owners' loyalty accounts, by `ownerKey`. */
const accountsOf = async (tx: Tx, owners: Voucher[]) => {
  const rows = await tx
    .select({
      id: loyaltyAccounts.id,
      ownerType: loyaltyAccounts.ownerType,
      ownerId: loyaltyAccounts.ownerId,
    })
    .from(loyaltyAccounts)
    .where(inArray(loyaltyAccounts.ownerId, [...new Set(owners.map((owner) => owner.ownerId))]));

  return new Map(rows.map((row) => [ownerKey(row), row.id]));
};

const payloadOf = (step: Step, accountId: string | null) => ({
  voucherId: step.voucher.id,
  campaignId: step.voucher.campaignId,
  campaignTitle: step.campaign.title,
  voucherType: step.voucher.voucherType,
  ownerType: step.voucher.ownerType,
  ownerId: step.voucher.ownerId,
  accountId,
  expiresAt: expiresAt(step.voucher, step.campaign)?.toISOString() ?? null,
  targetType: step.target?.targetType ?? null,
  targetId: step.target?.targetId ?? null,
  quantity: step.quantity ?? null,
  note: noteOf(step),
});

/** Writes the steps' history rows, and publishes the events of those core hears about. */
export const record = async (tx: Tx, steps: Step[]) => {
  if (!steps.length) return;

  await tx.insert(voucherHistory).values(
    steps.map((step) => ({
      orgId: step.voucher.orgId,
      voucherId: step.voucher.id,
      action: step.action,
      targetType: step.target?.targetType ?? null,
      targetId: step.target?.targetId ?? null,
      note: noteOf(step),
      createdBy: step.by.userId,
    })),
  );

  const told = steps.flatMap((step) => {
    const type = EVENTS[step.action];

    return type ? [{ step, type }] : [];
  });

  if (!told.length) return;

  const accounts = await accountsOf(
    tx,
    told.map(({ step }) => step.voucher),
  );

  await publishEvents(
    tx,
    told.flatMap(({ step, type }) => {
      const accountId = accounts.get(ownerKey(step.voucher)) ?? null;

      return eventsAbout(
        { id: accountId, ownerType: step.voucher.ownerType, ownerId: step.voucher.ownerId },
        {
          type,
          summary: summaryOf(step),
          actorUserId: step.by.userId,
          agentKeyId: step.by.agentKeyId,
          payload: payloadOf(step, accountId),
        },
        step.target,
      );
    }),
  );
};
