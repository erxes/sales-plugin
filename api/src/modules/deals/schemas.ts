import { z } from 'zod';
import { BROKER_TYPES, PRIORITIES } from '#/db/schema/deals.ts';
import { Id, Ids, Name } from '#/modules/shared.ts';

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
  startDate: When.nullish(),
  endDate: When.nullish(),
});

export type LineInput = z.infer<typeof LineInput>;

const ContactFields = {
  customerId: Id.nullish(),
  companyId: Id.nullish(),
};

export const DealFields = z.object({
  name: Name,
  description: z.string().max(20_000).default(''),
  priority: z.enum(PRIORITIES).nullish(),
  startDate: When.nullish(),
  closeDate: When.nullish(),
  reminderMinutes: z.int().min(0).max(525_600).nullish(),
  assignedUserIds: Ids.default([]),
  labelIds: Ids.default([]),
  ...ContactFields,
  fileIds: Ids.default([]),
  brokerType: z.enum(BROKER_TYPES).nullish(),
  brokerId: Id.nullish(),
  score: z.number().min(-1_000_000).max(1_000_000).nullish(),
  properties: z.record(z.string().max(100), z.unknown()).default({}),
  payments: z.record(z.string().max(50), Money).default({}),
  isComplete: z.boolean().default(false),
});

export const CreateDeal = DealFields.extend({
  stageId: Id,
  parentId: Id.nullish(),
  lines: z.array(LineInput).max(200).default([]),
});

/** Only the fields sent change. */
export const UpdateDeal = DealFields.partial().extend({ id: Id });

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
