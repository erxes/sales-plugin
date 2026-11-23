import { Currency } from '@erxes/core-contract';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { BROKER_TYPES, dealInvoices, dealLines, deals, PRIORITIES } from '#/db/schema/deals.ts';
import { FilterParam } from '@erxes/plugin-sdk/filter';
import { Id, Ids, Name, Quantity } from '#/modules/shared.ts';

export const Deal = createSelectSchema(deals).omit({ orgId: true });
export const DealLine = createSelectSchema(dealLines).omit({ orgId: true });
export const DealInvoice = createSelectSchema(dealInvoices).omit({ orgId: true });

export const Money = z.int().min(0).max(1_000_000_000_000);
const Percent = z.number().min(0).max(100);
const When = z.coerce.date();

export const LineInput = z.object({
  /** Core's product: name, unit and price default to the product's. */
  productId: Id.nullish(),
  name: Name.optional(),
  unit: z.string().trim().min(1).max(20).nullish(),
  quantity: Quantity(1_000_000_000),
  /** Defaults to the product's currency, else the deal's. */
  currency: Currency.optional(),
  /** In the currency's smallest unit; defaults to the product's price in its own currency. */
  unitPrice: Money.optional(),
  /** The member's own discount in percent; when 0, `manualDiscount` is the amount off. */
  discountPercent: Percent.default(0),
  manualDiscount: Money.default(0),
  taxPercent: Percent.default(0),
  vatApplied: z.boolean().default(false),
  used: z.boolean().default(true),
  assignedUserId: Id.nullish(),
  branchId: Id.nullish(),
  departmentId: Id.nullish(),
  startDate: When.nullish(),
  endDate: When.nullish(),
});

export type LineInput = z.infer<typeof LineInput>;

const ContactFields = {
  customerId: Id.nullish(),
  companyId: Id.nullish(),
};

/** What a payment type that takes the customer's code reads from their QR: the customer's id. */
const CustomerCode = z.string().trim().min(1).max(200);

/** A deal's own fields. No defaults here: an update changes only what it sends. */
const dealFields = {
  name: Name,
  description: z.string().max(20_000),
  priority: z.enum(PRIORITIES).nullish(),
  startDate: When.nullish(),
  closeDate: When.nullish(),
  reminderMinutes: z.int().min(0).max(525_600).nullish(),
  assignedUserIds: Ids,
  labelIds: Ids,
  departmentIds: Ids,
  branchIds: Ids,
  ...ContactFields,
  fileIds: Ids,
  brokerType: z.enum(BROKER_TYPES).nullish(),
  brokerId: Id.nullish(),
  score: z.number().min(-1_000_000).max(1_000_000).nullish(),
  properties: z.record(z.string().max(100), z.unknown()),
  /** Paid by payment type in the deal's currency; online types fill in from their invoices. */
  payments: z.record(z.string().max(50), Money),
  foreignPayments: z
    .array(z.object({ type: z.string().max(50), currency: Currency, amount: Money.min(1) }))
    .max(50),
  isComplete: z.boolean(),
};

export const CreateDeal = z.object({
  ...dealFields,
  description: dealFields.description.default(''),
  assignedUserIds: dealFields.assignedUserIds.default([]),
  labelIds: dealFields.labelIds.default([]),
  departmentIds: dealFields.departmentIds.default([]),
  branchIds: dealFields.branchIds.default([]),
  fileIds: dealFields.fileIds.default([]),
  properties: dealFields.properties.default({}),
  payments: dealFields.payments.default({}),
  foreignPayments: dealFields.foreignPayments.default([]),
  isComplete: dealFields.isComplete.default(false),
  stageId: Id,
  parentId: Id.nullish(),
  lines: z.array(LineInput).max(200).default([]),
  customerCode: CustomerCode.optional(),
});

/** To `stageId`, just before `beforeId` or last without it. */
export const MoveDeal = z.object({ id: Id, stageId: Id, beforeId: Id.optional() });

/** Only the fields sent change. */
export const UpdateDeal = z
  .object(dealFields)
  .partial()
  .extend({ id: Id, customerCode: CustomerCode.optional() });

export const DealFilters = z.object({
  pipelineId: Id.optional(),
  stageId: Id.optional(),
  /** Name or number. */
  search: z.string().trim().max(200).optional(),
  /** The filter bar's conditions on the fields in `dealFilterFields`. */
  filter: FilterParam.optional(),
  /**
   * Deals of these customers or companies: one whose customer is in `customerIds` or whose
   * company is in `companyIds` (a relation tab's contacts).
   */
  customerIds: Ids.optional(),
  companyIds: Ids.optional(),
  archived: z.boolean().default(false),
  /** Archived deals too, whatever `archived` says. */
  withArchived: z.boolean().optional(),
  /** Deals these members created. */
  createdBy: Ids.optional(),
  /** Deals whose number contains this. */
  number: z.string().trim().max(100).optional(),
  /** Each range takes either end alone; both ends count. */
  closeFrom: When.optional(),
  closeTo: When.optional(),
  createdFrom: When.optional(),
  createdTo: When.optional(),
  stageChangedFrom: When.optional(),
  stageChangedTo: When.optional(),
});

export type DealFilters = z.infer<typeof DealFilters>;
