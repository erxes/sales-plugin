import type { PricingPlan, PricingPlanInput } from '~/lib/types.ts';

// The plan form: every field of a plan, a missing priority as `none` so a select can hold it.

type Kept = Omit<
  PricingPlan,
  'id' | 'createdBy' | 'updatedBy' | 'createdAt' | 'updatedAt' | 'priority'
>;

export type PlanDraft = Kept & { priority: NonNullable<PricingPlan['priority']> | 'none' };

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
  customerIds: [] as string[],
  customerTagIds: [] as string[],
  customerExcludeTagIds: [] as string[],
  customerSegmentIds: [] as string[],
  companyIds: [] as string[],
  companyTagIds: [] as string[],
  companyExcludeTagIds: [] as string[],
  companySegmentIds: [] as string[],
  userIds: [] as string[],
  brokerCustomerIds: [] as string[],
  brokerCustomerTagIds: [] as string[],
  brokerCustomerExcludeTagIds: [] as string[],
  brokerCustomerSegmentIds: [] as string[],
  brokerCompanyIds: [] as string[],
  brokerCompanyTagIds: [] as string[],
  brokerCompanyExcludeTagIds: [] as string[],
  brokerCompanySegmentIds: [] as string[],
  brokerUserIds: [] as string[],
};

export type AudienceField = keyof typeof noAudience;

const blank = (): PlanDraft => ({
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
  departmentIds: [],
  branchIds: [],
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
export const planDraftOf = (plan?: PricingPlan): PlanDraft =>
  plan ? { ...plan, priority: plan.priority ?? 'none' } : blank();

export const planInputOf = ({ priority, ...draft }: PlanDraft): PricingPlanInput => ({
  ...draft,
  name: draft.name.trim(),
  priority: priority === 'none' ? null : priority,
});
