import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { BROKER_TYPES, dealLines, deals, PRIORITIES } from '#/db/schema/deals.ts';
import { Id, Ids, Name } from '#/modules/shared.ts';

export const Deal = createSelectSchema(deals).omit({ orgId: true });
export const DealLine = createSelectSchema(dealLines).omit({ orgId: true });

const Money = z.int().min(0).max(1_000_000_000_000);
const Percent = z.number().min(0).max(100);
const When = z.coerce.date();

export const LineInput = z.object({
  /** Core's product: name, unit and price default to the product's. */
  productId: Id.nullish(),
  name: Name.optional(),
  unit: z.string().trim().min(1).max(20).nullish(),
  quantity: z.number().positive().max(1_000_000_000),
  /** In the smallest unit; defaults to the product's price. */
  unitPrice: Money.optional(),
  /** A fixed discount wins over a percent. */
  discount: Money.optional(),
  discountPercent: Percent.default(0),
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
  payments: z.record(z.string().max(50), Money),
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
  isComplete: dealFields.isComplete.default(false),
  stageId: Id,
  parentId: Id.nullish(),
  lines: z.array(LineInput).max(200).default([]),
});

/** Only the fields sent change. */
export const UpdateDeal = z.object(dealFields).partial().extend({ id: Id });

export const DealFilters = z.object({
  pipelineId: Id.optional(),
  stageId: Id.optional(),
  search: z.string().trim().max(200).optional(),
  assignedUserIds: Ids.optional(),
  /** Only deals assigned to nobody. */
  unassigned: z.boolean().optional(),
  customerId: Id.optional(),
  companyId: Id.optional(),
  labelIds: Ids.optional(),
  /** Deals of these departments or branches, or of teams under them. */
  departmentIds: Ids.optional(),
  branchIds: Ids.optional(),
  priority: z.enum(PRIORITIES).optional(),
  productId: Id.optional(),
  closeFrom: When.optional(),
  closeTo: When.optional(),
  createdFrom: When.optional(),
  createdTo: When.optional(),
  /** Close date before now and not complete. */
  overdue: z.boolean().optional(),
  archived: z.boolean().default(false),
  /** Only deals the member created, is assigned to or watches. */
  mine: z.boolean().optional(),
});

export type DealFilters = z.infer<typeof DealFilters>;
