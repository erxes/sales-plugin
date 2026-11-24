import type { PricingPlan, PricingPlanInput } from '~/lib/types.ts';
import type { AudienceField } from './audience.ts';

// The plan form: every field of a plan, a missing priority as `none` so a choice can hold it.

type Kept = Omit<
  PricingPlan,
  'id' | 'createdBy' | 'updatedBy' | 'createdAt' | 'updatedAt' | 'priority'
>;

export type PlanDraft = Kept & { priority: NonNullable<PricingPlan['priority']> | 'none' };

/** The tab of the plan's page each field is on. */
export const PLAN_FIELD_TABS: Record<
  keyof PlanDraft,
  'plan' | 'products' | 'where' | 'who' | 'rules' | 'when'
> = {
  name: 'plan',
  status: 'plan',
  type: 'plan',
  value: 'plan',
  priceAdjustType: 'plan',
  priceAdjustFactor: 'plan',
  bonusProductId: 'plan',
  applyType: 'products',
  productIds: 'products',
  excludeProductIds: 'products',
  bundles: 'products',
  categoryIds: 'products',
  excludeCategoryIds: 'products',
  tagIds: 'products',
  excludeTagIds: 'products',
  segmentIds: 'products',
  priority: 'where',
  branchIds: 'where',
  departmentIds: 'where',
  boardId: 'where',
  pipelineId: 'where',
  stageId: 'where',
  customerIds: 'who',
  customerSegmentIds: 'who',
  customerTagIds: 'who',
  customerExcludeTagIds: 'who',
  companyIds: 'who',
  companySegmentIds: 'who',
  companyTagIds: 'who',
  companyExcludeTagIds: 'who',
  userIds: 'who',
  brokerCustomerIds: 'who',
  brokerCustomerSegmentIds: 'who',
  brokerCustomerTagIds: 'who',
  brokerCustomerExcludeTagIds: 'who',
  brokerCompanyIds: 'who',
  brokerCompanySegmentIds: 'who',
  brokerCompanyTagIds: 'who',
  brokerCompanyExcludeTagIds: 'who',
  brokerUserIds: 'who',
  priceRules: 'rules',
  quantityRules: 'rules',
  expiryRules: 'rules',
  conditionRules: 'rules',
  startDate: 'when',
  endDate: 'when',
  activeWindows: 'when',
  closedDates: 'when',
  scheduleMoment: 'when',
};

export type RuleDiscount = Pick<
  PricingPlan['priceRules'][number],
  'discountType' | 'discountValue' | 'bonusProductId' | 'priceAdjustType' | 'priceAdjustFactor'
>;

export const blankDiscount: RuleDiscount = {
  discountType: 'default',
  discountValue: 0,
  bonusProductId: null,
  priceAdjustType: 'none',
  priceAdjustFactor: 0,
};

/** Who buys and who brokers, each empty for anyone. */
const noAudience = {
  customerIds: [],
  customerTagIds: [],
  customerExcludeTagIds: [],
  customerSegmentIds: [],
  companyIds: [],
  companyTagIds: [],
  companyExcludeTagIds: [],
  companySegmentIds: [],
  userIds: [],
  brokerCustomerIds: [],
  brokerCustomerTagIds: [],
  brokerCustomerExcludeTagIds: [],
  brokerCustomerSegmentIds: [],
  brokerCompanyIds: [],
  brokerCompanyTagIds: [],
  brokerCompanyExcludeTagIds: [],
  brokerCompanySegmentIds: [],
  brokerUserIds: [],
} satisfies Record<AudienceField, string[]>;

/** Where a new plan starts out: a POS's branch and department when it is added from there. */
export type PlanStart = { branchIds?: string[]; departmentIds?: string[] };

const blank = (start: PlanStart): PlanDraft => ({
  name: '',
  status: 'active',
  type: 'percentage',
  value: 0,
  priceAdjustType: 'none',
  priceAdjustFactor: 0,
  bonusProductId: null,
  priority: 'none',
  applyType: 'product',
  productIds: [],
  excludeProductIds: [],
  bundles: [],
  categoryIds: [],
  excludeCategoryIds: [],
  tagIds: [],
  excludeTagIds: [],
  segmentIds: [],
  ...noAudience,
  startDate: null,
  endDate: null,
  departmentIds: start.departmentIds ?? [],
  branchIds: start.branchIds ?? [],
  boardId: null,
  pipelineId: null,
  stageId: null,
  priceRules: [],
  quantityRules: [],
  expiryRules: [],
  conditionRules: [],
  activeWindows: [],
  closedDates: [],
  scheduleMoment: 'checkout',
});

/** A saved plan as the form edits it; its id and dates ride along and the API drops them. */
export const planDraftOf = (plan?: PricingPlan, start: PlanStart = {}): PlanDraft =>
  plan ? { ...plan, priority: plan.priority ?? 'none' } : blank(start);

export const planInputOf = ({ priority, ...draft }: PlanDraft): PricingPlanInput => ({
  ...draft,
  name: draft.name.trim(),
  priority: priority === 'none' ? null : priority,
});
