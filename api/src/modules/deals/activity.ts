import type { PluginMember } from '@erxes/plugin-sdk';
import { EVENTS, TIMELINES } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { type EventInput, publishEvent, publishEvents, subjectOf } from '#/db/core-functions.ts';
import type { deals } from '#/db/schema/deals.ts';
import type { stages } from '#/db/schema/pipelines.ts';
import type { TakenRate } from './rates.service.ts';

// What happens to a deal, published in the transaction that changes it. Each event names the
// deal as its entity (`sales.deal`), so it belongs on the deal's timeline; created, moved, won,
// lost and linked also name its customer or company, so they show on theirs.

/** A deal as the API reads it (`dealColumns`). */
type Deal = Omit<typeof deals.$inferSelect, 'orgId'>;

type Stage = typeof stages.$inferSelect;

type DealRef = Pick<Deal, 'id' | 'name'>;

/** The deal's own page, where its timeline is. */
export const dealLink = (id: string) => `/sales/deal/${id}`;

type DealEvent = Omit<EventInput, 'payload'> & { payload?: Record<string, unknown> };

/** `event` about `deal`, done by `member`; the payload starts with the deal. */
const aboutDeal = (
  member: PluginMember,
  deal: DealRef,
  { payload, ...event }: DealEvent,
): EventInput => ({
  actorUserId: member.userId,
  agentKeyId: member.agentKeyId,
  entityType: TIMELINES.deal,
  entityId: deal.id,
  link: dealLink(deal.id),
  ...event,
  payload: { dealId: deal.id, name: deal.name, ...payload },
});

const publishDeal = (tx: Tx, member: PluginMember, deal: DealRef, event: DealEvent) =>
  publishEvent(tx, aboutDeal(member, deal, event));

export const publishCreated = (tx: Tx, member: PluginMember, deal: Deal, stage: Stage) =>
  publishDeal(tx, member, deal, {
    type: EVENTS.dealCreated,
    summary: `Deal ${deal.name} created`,
    payload: { stageId: stage.id, stageName: stage.name, pipelineId: stage.pipelineId },
    ...subjectOf(deal),
  });

const OUTCOME = { won: EVENTS.dealWon, lost: EVENTS.dealLost } as const;

/** Events for a deal entering a stage: moved, and won or lost when the stage says so. */
export const publishStageEntry = async (
  tx: Tx,
  member: PluginMember,
  deal: Deal,
  from: Stage | null,
  to: Stage,
) => {
  const payload = {
    fromStageId: from?.id ?? null,
    fromStageName: from?.name ?? null,
    stageId: to.id,
    stageName: to.name,
    pipelineId: to.pipelineId,
    probability: to.probability,
    totalAmount: deal.totalAmount,
    currency: deal.currency,
  };

  const watchers = deal.watcherIds.filter((id) => id !== member.userId);

  if (from) {
    await publishDeal(tx, member, deal, {
      type: EVENTS.dealMoved,
      payload,
      ...subjectOf(deal),
      summary: `${deal.name} moved from ${from.name} to ${to.name}`,
      notify: { userIds: watchers, title: `${deal.name} moved to ${to.name}` },
    });
  }

  if (to.probability === 'won' || to.probability === 'lost') {
    await publishDeal(tx, member, deal, {
      type: OUTCOME[to.probability],
      payload,
      ...subjectOf(deal),
      summary: `${deal.name} ${to.probability}`,
      dedupeKey: `${deal.id}:${to.probability}:${deal.stageChangedAt.toISOString()}`,
    });
  }
};

const added = (before: string[], after: string[]) => after.filter((id) => !before.includes(id));

const members = (count: number) => (count === 1 ? 'a member' : `${count} members`);

/** Assigned and unassigned; newly assigned members other than the one assigning hear of it. */
export const publishAssignees = async (
  tx: Tx,
  member: PluginMember,
  deal: Pick<Deal, 'id' | 'name' | 'assignedUserIds'>,
  before: string[],
) => {
  const assigned = added(before, deal.assignedUserIds);
  const unassigned = added(deal.assignedUserIds, before);

  if (assigned.length) {
    await publishDeal(tx, member, deal, {
      type: EVENTS.dealAssigned,
      payload: { userIds: assigned },
      summary: `Assigned ${members(assigned.length)} to ${deal.name}`,
      notify: {
        userIds: assigned.filter((id) => id !== member.userId),
        title: `You were assigned ${deal.name}`,
        link: dealLink(deal.id),
      },
    });
  }

  if (unassigned.length) {
    await publishDeal(tx, member, deal, {
      type: EVENTS.dealUnassigned,
      payload: { userIds: unassigned },
      summary: `Unassigned ${members(unassigned.length)} from ${deal.name}`,
    });
  }
};

const CONTACTS = [
  ['customer', 'customerId'],
  ['company', 'companyId'],
] as const;

/** Linked and unlinked customers and companies; a linked one shows it on its own timeline. */
const contactEvents = (before: Deal, after: Deal): DealEvent[] =>
  CONTACTS.flatMap(([contactType, key]) => {
    const from = before[key];
    const to = after[key];

    if (from === to) return [];

    return [
      ...(from
        ? [
            {
              type: EVENTS.dealUnlinked,
              payload: { contactType, contactId: from },
              summary: `Unlinked a ${contactType} from ${after.name}`,
            },
          ]
        : []),
      ...(to
        ? [
            {
              type: EVENTS.dealLinked,
              payload: { contactType, contactId: to },
              summary: `Linked a ${contactType} to ${after.name}`,
              subjectType: contactType,
              subjectId: to,
            },
          ]
        : []),
    ];
  });

/** The fields `deals.update` changes that are told as "changed", and how a timeline names them. */
const FIELDS = [
  ['description', 'description'],
  ['priority', 'priority'],
  ['startDate', 'start date'],
  ['closeDate', 'close date'],
  ['reminderMinutes', 'reminder'],
  ['isComplete', 'completion'],
  ['labelIds', 'labels'],
  ['departmentIds', 'departments'],
  ['branchIds', 'branches'],
  ['fileIds', 'attachments'],
  ['brokerType', 'broker type'],
  ['brokerId', 'broker'],
  ['score', 'score'],
  ['properties', 'custom fields'],
  ['payments', 'payments'],
] as const satisfies readonly (readonly [keyof Deal, string])[];

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** One changed event per field that changed: renamed, or the field with before and after. */
const fieldEvents = (before: Deal, after: Deal): DealEvent[] => [
  ...(before.name === after.name
    ? []
    : [
        {
          type: EVENTS.dealChanged,
          payload: { field: 'name', before: before.name, after: after.name },
          summary: `Renamed ${before.name} to ${after.name}`,
        },
      ]),
  ...FIELDS.filter(([field]) => !same(before[field], after[field])).map(([field, label]) => ({
    type: EVENTS.dealChanged,
    payload: { field, before: before[field], after: after[field] },
    summary: `Changed the ${label} of ${after.name}`,
  })),
];

/** What `deals.update` changed: fields, customer and company, then assignees. */
export const publishChanges = async (tx: Tx, member: PluginMember, before: Deal, after: Deal) => {
  await publishEvents(
    tx,
    [...fieldEvents(before, after), ...contactEvents(before, after)].map((event) =>
      aboutDeal(member, after, event),
    ),
  );
  await publishAssignees(tx, member, after, before.assignedUserIds);
};

const listed = (names: string[]) =>
  names.length <= 3 ? names.join(', ') : `${names.length} products`;

/** Products added to, changed on or removed from the deal. */
export const publishLines = (
  tx: Tx,
  member: PluginMember,
  deal: DealRef,
  change: 'added' | 'changed' | 'removed',
  lines: { id: string; name: string }[],
) => {
  const names = lines.map((line) => line.name);

  const summary = {
    added: `Added ${listed(names)} to ${deal.name}`,
    changed: `Changed ${listed(names)} on ${deal.name}`,
    removed: `Removed ${listed(names)} from ${deal.name}`,
  }[change];

  return publishDeal(tx, member, deal, {
    type: EVENTS.dealProductsChanged,
    payload: { change, lineIds: lines.map((line) => line.id), names },
    summary,
  });
};

export const publishChecked = (
  tx: Tx,
  member: PluginMember,
  deal: DealRef,
  item: { id: string; checklistId: string; content: string; checked: boolean },
) =>
  publishDeal(tx, member, deal, {
    type: EVENTS.dealChecklistChecked,
    payload: {
      checklistId: item.checklistId,
      itemId: item.id,
      content: item.content,
      checked: item.checked,
    },
    summary: `${item.checked ? 'Checked' : 'Unchecked'} "${item.content}" on ${deal.name}`,
  });

/** Archived or restored, one event per deal. */
export const publishArchived = (tx: Tx, member: PluginMember, list: DealRef[], archived: boolean) =>
  publishEvents(
    tx,
    list.map((deal) =>
      aboutDeal(member, deal, {
        type: archived ? EVENTS.dealArchived : EVENTS.dealRestored,
        summary: `${deal.name} ${archived ? 'archived' : 'restored'}`,
      }),
    ),
  );

/** On the copy's timeline: where it came from. */
export const publishCopied = (tx: Tx, member: PluginMember, source: DealRef, copy: DealRef) =>
  publishDeal(tx, member, copy, {
    type: EVENTS.dealCopied,
    payload: { sourceId: source.id, sourceName: source.name },
    summary: `Copied from ${source.name}`,
  });

/** A rate as the timeline keeps it. */
const told = ({ currency, rate, rateDate, baseCurrency }: TakenRate) => ({
  currency,
  rate,
  rateDate,
  baseCurrency,
});

const rateText = (rate: TakenRate) =>
  `1 ${rate.currency} = ${rate.rate} ${rate.baseCurrency} (${rate.rateDate})`;

/** "Use today's rate": the deal's rates before and after. */
export const publishRates = (
  tx: Tx,
  member: PluginMember,
  deal: DealRef,
  before: TakenRate[],
  after: TakenRate[],
) =>
  publishDeal(tx, member, deal, {
    type: EVENTS.dealChanged,
    payload: { field: 'rates', before: before.map(told), after: after.map(told) },
    summary: `Took today's exchange rates on ${deal.name}: ${after.map(rateText).join(', ')}`,
  });
