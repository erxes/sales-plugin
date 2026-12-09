import { FilterParam } from '@erxes/plugin-sdk/filter';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import {
  ASSIGNMENT_AUDIENCES,
  ASSIGNMENT_REWARDS,
  ASSIGNMENT_SCHEDULES,
  ASSIGNMENT_STATUSES,
  AWARD_STATUSES,
  loyaltyAssignmentAwards,
  loyaltyAssignmentRuns,
  loyaltyAssignments,
} from '#/db/schema/assignments.ts';
import { OWNER_TYPES } from '#/db/schema/loyalty.ts';
import { Id, Ids, Name } from '#/modules/shared.ts';
import { VoucherState } from '../vouchers/schemas.ts';

/** Who an assignment reaches: the members of a segment (core's shared view), or picked owners. */
export const Audience = z.object({
  ownerType: z.enum(OWNER_TYPES),
  audience: z.enum(ASSIGNMENT_AUDIENCES),
  segmentId: Id.nullable().default(null),
  ownerIds: Ids.default([]),
});

export type Audience = z.infer<typeof Audience>;

/**
 * An assignment as the form sends it. Only the fields its audience, reward and schedule use are
 * kept; the service says which one is missing.
 */
export const AssignmentFields = Audience.extend({
  title: Name,
  description: z.string().trim().max(2000).default(''),
  reward: z.enum(ASSIGNMENT_REWARDS),
  /** The programme a points or tier reward goes into. */
  programId: Id.nullable().default(null),
  /** Whole points, as core's programmes hold them. */
  points: z.int().min(1, 'Points must be more than zero').max(1e9).nullable().default(null),
  /** The campaign whose new code each owner gets. */
  couponCampaignId: Id.nullable().default(null),
  /** The campaign whose new voucher each owner gets. */
  voucherCampaignId: Id.nullable().default(null),
  /** The tier's key in the programme. */
  tier: z.string().trim().min(1).max(64).nullable().default(null),
  schedule: z.enum(ASSIGNMENT_SCHEDULES).default('once'),
  /** The first run waits until then; null: it runs once made active. */
  runAt: z.coerce.date().nullable().default(null),
  /** A daily assignment stops after this; null: until it is paused or archived. */
  endsAt: z.coerce.date().nullable().default(null),
});

export type AssignmentFields = z.infer<typeof AssignmentFields>;

export const UpdateAssignment = AssignmentFields.extend({ id: Id });

const Assignment = createSelectSchema(loyaltyAssignments).omit({ orgId: true });

/** An assignment with how many owners it has awarded, skipped and failed across its runs. */
export const AssignmentRow = Assignment.extend({
  awarded: z.number(),
  skipped: z.number(),
  failed: z.number(),
});

export const AssignmentFilters = z.object({
  /** Title. */
  search: z.string().trim().max(200).optional(),
  /** The filter bar's conditions on the fields in `assignmentFilterFields`. */
  filter: FilterParam.optional(),
  status: z.enum(ASSIGNMENT_STATUSES).optional(),
});

export type AssignmentFilters = z.infer<typeof AssignmentFilters>;

export const AssignmentRun = createSelectSchema(loyaltyAssignmentRuns).omit({ orgId: true });

/**
 * What one owner got, with the code a coupon reward gave and the state of the voucher a voucher
 * reward gave (null once the voucher is removed).
 */
export const AssignmentAward = createSelectSchema(loyaltyAssignmentAwards)
  .omit({ orgId: true })
  .extend({ couponCode: z.string().nullable(), voucherState: VoucherState.nullable() });

/** What one owner got from each assignment, with the assignment's title and reward. */
export const OwnerAward = AssignmentAward.extend({
  title: z.string(),
  reward: z.enum(ASSIGNMENT_REWARDS),
  programId: z.string().nullable(),
  points: z.number().nullable(),
});

export const AwardFilters = z.object({
  assignmentId: Id,
  runId: Id.optional(),
  status: z.enum(AWARD_STATUSES).optional(),
});

/** How many owners an audience reaches now, and the first few. */
export const Reach = z.object({
  count: z.number(),
  /** Core stopped counting at `count`: there are more. */
  capped: z.boolean(),
  ownerIds: z.array(z.string()),
});

export type Reach = z.infer<typeof Reach>;
