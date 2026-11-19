import { z } from 'zod';
import {
  type DealRelation,
  type dealLines,
  type deals,
  type PRIORITIES,
  TIME_TRACK_STATUSES,
  type TimeTrack,
} from '#/db/schema/deals.ts';
import {
  Bool,
  type Context,
  type Converted,
  firstTime,
  Id,
  Ids,
  IMPORTER,
  invalid,
  Json,
  JsonList,
  mapIds,
  mapOne,
  Num,
  Text,
  toMinor,
  When,
} from './common.ts';
import { convertProperties } from './properties.ts';

/** Old deals, purchases and growth hacks, with their product lines (`productsData`). */

/** Old priorities, by their label; blank and `No Priority` are none. */
const PRIORITY: Record<string, (typeof PRIORITIES)[number] | null> = {
  Critical: 'critical',
  High: 'high',
  Medium: 'normal',
  Normal: 'normal',
  Low: 'low',
  Minor: 'low',
  'No Priority': null,
};

const LegacyLine = z.object({
  id: Text,
  productId: Text,
  name: Text,
  uom: Text,
  quantity: Num,
  unitPrice: Num,
  discountPercent: Num,
  discount: Num,
  taxPercent: Num,
  tax: Num,
  vatPercent: Num,
  amount: Num,
  currency: Text,
  tickUsed: z.unknown().optional(),
  assignUserId: Text,
  branchId: Text,
  departmentId: Text,
  startDate: When,
  endDate: When,
});

const LegacyDeal = z.object({
  id: Id,
  stageId: Text,
  initialStageId: Text,
  parentId: Text,
  number: Text,
  name: Text,
  description: Text,
  order: Num,
  priority: Text,
  status: Text,
  startDate: When,
  closeDate: When,
  stageChangedDate: When,
  reminderMinute: Num,
  isComplete: Bool,
  assignedUserIds: Ids,
  watchedUserIds: Ids,
  labelIds: Ids,
  tagIds: Ids,
  departmentIds: Ids,
  branchIds: Ids,
  brokerType: Text,
  brokerId: Text,
  customerId: Text,
  companyId: Text,
  customFieldsData: JsonList,
  propertiesData: Json,
  paymentsData: Json,
  mobileAmounts: JsonList,
  timeTrack: Json,
  productsData: JsonList,
  attachments: JsonList,
  expensesData: JsonList,
  userId: Text,
  modifiedBy: Text,
  createdAt: When,
  modifiedAt: When,
  updatedAt: When,
});

type LegacyDealDoc = z.infer<typeof LegacyDeal>;

/** What the import knows about a deal besides its own document. */
export interface DealLinks {
  /** The stage the deal lands in: its own when imported, else the no-stage one. */
  stageOf: (stageId: string | null) => string;
  /** The deal's labels in its stage's pipeline by their imported ids, its tags made labels there. */
  labelsIn: (stageId: string, labelIds: string[], tagIds: string[]) => string[];
  /** Its customer, company and related deals, from `conformities` and the document. */
  contacts: (
    dealId: string,
    doc: { customerId: string | null; companyId: string | null },
  ) => { customerId: string | null; companyId: string | null; relations: DealRelation[] };
  /** A core product's name, for lines that only hold its id. */
  productName: (productId: string) => string | null;
}

export type DealRow = typeof deals.$inferInsert;

export type LineRow = typeof dealLines.$inferInsert;

/** An old line with nothing in it (`{}`, left by the old form). */
const isBlankLine = (line: z.infer<typeof LegacyLine>) =>
  !line.productId && !line.name && (line.amount ?? 0) === 0 && (line.unitPrice ?? 0) === 0;

const convertLine = (
  line: z.infer<typeof LegacyLine>,
  index: number,
  dealId: string,
  context: Context,
  links: DealLinks,
): LineRow => {
  const currency = line.currency ?? context.currency;
  const productId = mapOne(context, 'product', line.productId);
  const quantity = line.quantity ?? 1;
  const unitPrice = toMinor(line.unitPrice, currency);
  const discount = toMinor(line.discount, currency);
  const tax = toMinor(line.tax, currency);

  return {
    id: `${dealId}/${line.id ?? index}`,
    orgId: context.orgId,
    dealId,
    productId,
    name: line.name ?? (productId ? links.productName(productId) : null) ?? 'Product',
    unit: line.uom,
    quantity,
    unitPrice,
    discountPercent: line.discountPercent ?? 0,
    discount,
    taxPercent: line.taxPercent ?? 0,
    tax,
    vatApplied: (line.vatPercent ?? 0) > 0,
    amount:
      line.amount === null
        ? Math.round(quantity * unitPrice) - discount + tax
        : toMinor(line.amount, currency),
    used: line.tickUsed !== false,
    assignedUserId: mapOne(context, 'user', line.assignUserId),
    branchId: mapOne(context, 'unit', line.branchId),
    departmentId: mapOne(context, 'unit', line.departmentId),
    startDate: line.startDate,
    endDate: line.endDate,
    order: index,
  };
};

/** The lines, the currency they share (else the organisation's) and a note when they differ. */
const convertLines = (deal: LegacyDealDoc, context: Context, links: DealLinks) => {
  const parsed = deal.productsData.flatMap((item) => {
    const line = LegacyLine.safeParse(item);

    return line.success && !isBlankLine(line.data) ? [line.data] : [];
  });

  const currencies = new Set(parsed.map((line) => line.currency ?? context.currency));
  const [only] = currencies;
  const currency = currencies.size === 1 && only ? only : context.currency;

  return {
    currency,
    lines: parsed.map((line, index) => convertLine(line, index, deal.id, context, links)),
    notes:
      currencies.size > 1
        ? ['lines in more than one currency; the deal keeps the organisation’s']
        : [],
  };
};

/** Paid amounts by payment type, in the smallest unit; online payments under `mobile`. */
const convertPayments = (deal: LegacyDealDoc, currency: string) => {
  const payments: Record<string, number> = {};

  for (const [type, paid] of Object.entries(deal.paymentsData ?? {})) {
    const payment = Json.parse(paid);
    const amount = Num.parse(payment?.amount);

    if (amount) payments[type] = toMinor(amount, Text.parse(payment?.currency) ?? currency);
  }

  const mobile = deal.mobileAmounts.reduce((sum, item) => sum + (Num.parse(item.amount) ?? 0), 0);

  if (mobile > 0) payments.mobile = toMinor(mobile, currency);

  return payments;
};

const convertTimeTrack = (deal: LegacyDealDoc): TimeTrack | null => {
  const status = Text.parse(deal.timeTrack?.status);
  const known = TIME_TRACK_STATUSES.find((value) => value === status);

  if (!known) return null;

  const startedAt = When.parse(deal.timeTrack?.startDate);

  return {
    status: known,
    spentSeconds: Math.max(0, Math.trunc(Num.parse(deal.timeTrack?.timeSpent) ?? 0)),
    startedAt: known === 'started' && startedAt ? startedAt.toISOString() : null,
  };
};

/** A document with nothing to keep: no stage, name, description, product or field value. */
const isEmpty = (deal: LegacyDealDoc, lines: LineRow[], properties: Record<string, unknown>) =>
  !deal.stageId &&
  !deal.name &&
  !deal.description &&
  lines.length === 0 &&
  Object.keys(properties).length === 0;

export const convertDeal = (
  doc: unknown,
  context: Context,
  links: DealLinks,
): Converted<{ deal: DealRow; lines: LineRow[] }> => {
  const parsed = LegacyDeal.safeParse(doc);

  if (!parsed.success) return { skip: invalid(parsed.error) };

  const deal = parsed.data;
  const priority = deal.priority === null ? null : PRIORITY[deal.priority];

  if (priority === undefined) return { skip: `unknown priority ${deal.priority}` };

  const { currency, lines, notes } = convertLines(deal, context, links);
  const properties = convertProperties(deal.propertiesData, deal.customFieldsData, context);

  if (isEmpty(deal, lines, properties)) {
    return { skip: 'empty document: no stage, name, description, products or field values' };
  }

  const stageId = links.stageOf(deal.stageId);
  const contacts = links.contacts(deal.id, deal);
  const timeTrack = convertTimeTrack(deal);

  if (stageId !== deal.stageId)
    notes.push(
      deal.stageId
        ? 'stage not imported: placed in Deals without a stage'
        : 'no stage: placed in Deals without a stage',
    );

  if (!deal.name) notes.push('no name');

  if (deal.attachments.length > 0) notes.push('attachments left out: files come in a later step');

  if (deal.expensesData.length > 0) notes.push('expenses left out: no place');

  if (deal.timeTrack && !timeTrack) notes.push('time track with an unknown status left out');

  return {
    row: {
      deal: {
        id: deal.id,
        orgId: context.orgId,
        stageId,
        initialStageId:
          deal.initialStageId && links.stageOf(deal.initialStageId) === deal.initialStageId
            ? deal.initialStageId
            : stageId,
        parentId: deal.parentId,
        number: deal.number,
        name: deal.name ?? deal.number ?? 'Untitled deal',
        description: deal.description ?? '',
        order: deal.order ?? 0,
        priority,
        startDate: deal.startDate,
        closeDate: deal.closeDate,
        reminderMinutes: deal.reminderMinute === null ? null : Math.trunc(deal.reminderMinute),
        isComplete: deal.isComplete,
        assignedUserIds: mapIds(context, 'user', deal.assignedUserIds),
        watcherIds: mapIds(context, 'user', deal.watchedUserIds),
        labelIds: links.labelsIn(stageId, deal.labelIds, deal.tagIds),
        departmentIds: mapIds(context, 'unit', deal.departmentIds),
        branchIds: mapIds(context, 'unit', deal.branchIds),
        customerId: contacts.customerId,
        companyId: contacts.companyId,
        ...broker(deal, context),
        properties,
        payments: convertPayments(deal, currency),
        totalAmount: lines.reduce((sum, line) => sum + (line.used === false ? 0 : line.amount), 0),
        unusedAmount: lines.reduce((sum, line) => sum + (line.used === false ? line.amount : 0), 0),
        currency,
        timeTrack,
        relations: contacts.relations,
        ...stamps(deal, context),
      },
      lines,
    },
    notes,
  };
};

/** When and by whom: the creator falls back to who changed it, then to its first assignee. */
const stamps = (deal: LegacyDealDoc, context: Context) => ({
  stageChangedAt: firstTime(deal.id, deal.stageChangedDate, deal.modifiedAt, deal.createdAt),
  archivedAt:
    deal.status === 'archived'
      ? (deal.modifiedAt ?? deal.updatedAt ?? deal.createdAt ?? new Date(0))
      : null,
  createdBy:
    mapOne(context, 'user', deal.userId ?? deal.modifiedBy ?? deal.assignedUserIds[0] ?? null) ??
    IMPORTER,
  updatedBy: mapOne(context, 'user', deal.modifiedBy),
  createdAt: firstTime(deal.id, deal.createdAt, deal.modifiedAt),
  updatedAt: firstTime(deal.id, deal.modifiedAt, deal.updatedAt, deal.createdAt),
});

const broker = (deal: LegacyDealDoc, context: Context) => {
  const type =
    deal.brokerType === 'customer' || deal.brokerType === 'company' || deal.brokerType === 'user'
      ? deal.brokerType
      : null;

  return type && deal.brokerId
    ? { brokerType: type, brokerId: context.mapId(type, deal.brokerId) }
    : { brokerType: null, brokerId: null };
};
