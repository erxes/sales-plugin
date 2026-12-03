import type { PluginMember } from '@erxes/plugin-sdk';
import { TIMELINE_OF, TIMELINES } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { type EventInput, publishEvents } from '#/db/core-functions.ts';
import type { EntryAction, OwnerType } from '#/db/schema/loyalty.ts';
import { LOYALTY_EVENTS } from '#/loyalty-manifest.ts';

// What the ledger tells core: each change shows on the owner's timeline, the account's
// Activity tab and, when it was for a deal or POS order, that record's.

/** Who or what made a change: a member, or an automation, period run or assignment acting for one. */
export interface Via {
  /** The member; an automation's owner; for a period run, the wallet's maker. */
  createdBy: string | null;
  agentKeyId?: string;
  /** `qualification`: a wallet's tier thresholds (`viaId`), with why in `viaName`. */
  viaType?: 'automation' | 'period_run' | 'assignment' | 'qualification' | null;
  viaId?: string | null;
  viaName?: string | null;
  runId?: string | null;
}

export const viaMember = ({ userId, agentKeyId }: PluginMember): Via => ({
  createdBy: userId,
  agentKeyId,
});

export const viaColumns = (via: Via) => ({
  createdBy: via.createdBy,
  viaType: via.viaType ?? null,
  viaId: via.viaId ?? null,
  viaName: via.viaName ?? null,
  runId: via.runId ?? null,
});

interface AccountRef {
  /** Null for an owner with no account yet: the event shows on the owner alone. */
  id: string | null;
  ownerType: OwnerType;
  ownerId: string;
}

type RecordRef = { targetType: string | null; targetId: string | null };

const subjectOf = (account: AccountRef) =>
  account.ownerType === 'user'
    ? {}
    : { subjectType: account.ownerType, subjectId: account.ownerId };

const isTimeline = (type: string | null): type is keyof typeof TIMELINE_OF =>
  type !== null && type in TIMELINE_OF;

/** The event on the owner and the account, and a copy on the record it was for. */
export const eventsAbout = (
  account: AccountRef,
  event: Omit<EventInput, 'entityType' | 'entityId'>,
  target: RecordRef = { targetType: null, targetId: null },
): EventInput[] => [
  {
    ...event,
    ...subjectOf(account),
    ...(account.id ? { entityType: TIMELINES.loyaltyAccount, entityId: account.id } : {}),
  },
  ...(isTimeline(target.targetType) && target.targetId
    ? [
        {
          ...event,
          summary: `${event.summary ?? ''} of the ${account.ownerType}`,
          entityType: TIMELINE_OF[target.targetType],
          entityId: target.targetId,
        },
      ]
    : []),
];

/** Publishes `eventsAbout` the account. */
export const publishAbout = (
  tx: Tx,
  account: AccountRef,
  event: Omit<EventInput, 'entityType' | 'entityId'>,
  target?: RecordRef,
) => publishEvents(tx, eventsAbout(account, event, target));

const POINT_EVENTS: Record<EntryAction, string> = {
  add: LOYALTY_EVENTS.pointsAdded,
  subtract: LOYALTY_EVENTS.pointsSpent,
  refund: LOYALTY_EVENTS.pointsRefunded,
  expire: LOYALTY_EVENTS.pointsExpired,
  reset: LOYALTY_EVENTS.pointsReset,
};

/** "added 18 points to Bonus (120 → 138)"; a refund says what it undoes by its sign. */
const describeChange = (
  action: EntryAction,
  change: number,
  walletName: string,
  previous: number,
  next: number,
) => {
  const points = Math.abs(change);
  const balance = `(${previous} → ${next})`;

  switch (action) {
    case 'add':
      return `added ${points} points to ${walletName} ${balance}`;
    case 'subtract':
      return `took ${points} points from ${walletName} for a payment ${balance}`;
    case 'expire':
      return `expired ${points} points in ${walletName} ${balance}`;
    case 'reset':
      return `reset ${walletName} ${balance}`;
    case 'refund':
      return change >= 0
        ? `returned ${points} points paid with ${walletName} ${balance}`
        : `took back ${points} points earned in ${walletName} ${balance}`;
  }
};

export interface PointsChange {
  entryId: string;
  action: EntryAction;
  walletId: string;
  walletName: string;
  /** What the balance moved; a pending earning moves only `pending`. */
  change: number;
  points: number;
  previous: number;
  next: number;
  createdBy: string | null;
  agentKeyId?: string;
  targetType: string | null;
  targetId: string | null;
  /** The assignment that gave the points, which the timeline names. */
  assignment?: string | null;
}

export const publishPoints = (tx: Tx, account: AccountRef, change: PointsChange) =>
  publishAbout(
    tx,
    account,
    {
      type: POINT_EVENTS[change.action],
      summary: `${describeChange(
        change.action,
        change.change || change.points,
        change.walletName,
        change.previous,
        change.next,
      )}${change.assignment ? ` from ${change.assignment}` : ''}`,
      actorUserId: change.createdBy ?? undefined,
      agentKeyId: change.agentKeyId,
      payload: {
        accountId: account.id,
        entryId: change.entryId,
        walletId: change.walletId,
        walletName: change.walletName,
        points: change.points,
        balance: change.next,
        targetType: change.targetType,
        targetId: change.targetId,
      },
    },
    change,
  );
