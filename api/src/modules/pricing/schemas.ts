import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import {
  APPLY_TYPES,
  EXPIRY_TYPES,
  PLAN_PRIORITIES,
  PLAN_STATUSES,
  PLAN_TYPES,
  PRICE_ADJUST_TYPES,
  pricingFixedValues,
  pricingPlans,
  RULE_DISCOUNT_TYPES,
  RULE_TYPES,
  SCHEDULE_MOMENTS,
  type ActiveWindow,
} from '#/db/schema/pricing.ts';
import { Id, Ids, Name } from '#/modules/shared.ts';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MONTH_DAY = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const Time = z.string().regex(TIME, 'HH:mm');
const EndTime = z.union([Time, z.literal('24:00')]);

const MonthDay = z
  .string()
  .regex(MONTH_DAY, 'MM-DD')
  .refine(
    (value) => Number(value.slice(3)) <= (DAYS_IN_MONTH[Number(value.slice(0, 2)) - 1] ?? 0),
    'No such day',
  );

const daysOf = (min: number, max: number, message: string) =>
  z
    .array(z.int().min(min).max(max))
    .min(1, message)
    .max(31)
    .transform((days) => [...new Set(days)].toSorted((a, b) => a - b));

const times = { startTime: Time, endTime: EndTime };

/** A window keeps only what its type reads. */
const ActiveWindowInput = z
  .discriminatedUnion('type', [
    z.object({ type: z.literal('daily'), ...times }),
    z.object({
      type: z.literal('weekly'),
      ...times,
      weekDays: daysOf(0, 6, 'A weekly window needs week days'),
    }),
    z.object({
      type: z.literal('monthly'),
      ...times,
      monthDays: daysOf(1, 31, 'A monthly window needs days of the month'),
    }),
    z.object({ type: z.literal('yearly'), ...times, fromMonthDay: MonthDay, toMonthDay: MonthDay }),
  ])
  .refine((window) => window.startTime !== window.endTime, {
    message: 'A window cannot start and end at the same time',
    path: ['endTime'],
  }) satisfies z.ZodType<ActiveWindow>;

const Windows = z.array(ActiveWindowInput).max(50);

const ClosedDates = z
  .array(z.string().regex(DAY, 'YYYY-MM-DD'))
  .max(366)
  .transform((dates) => [...new Set(dates)].toSorted());

const Moment = z.enum(SCHEDULE_MOMENTS);

/** What a rule gives; a percent is at most 100 and a bonus names its product. */
const RuleDiscount = {
  discountType: z.enum(RULE_DISCOUNT_TYPES).default('default'),
  discountValue: z.number().min(0).default(0),
  bonusProductId: Id.nullable().default(null),
  priceAdjustType: z.enum(PRICE_ADJUST_TYPES).default('none'),
  priceAdjustFactor: z.int().min(0).max(9).default(0),
};

const checkDiscount = <T extends z.ZodType<z.infer<z.ZodObject<typeof RuleDiscount>>>>(rule: T) =>
  rule
    .refine((value) => value.discountType !== 'percentage' || value.discountValue <= 100, {
      message: 'A percent is at most 100',
      path: ['discountValue'],
    })
    .refine((value) => value.discountType !== 'bonus' || value.bonusProductId, {
      message: 'Choose the bonus product',
      path: ['bonusProductId'],
    });

const Threshold = { type: z.enum(RULE_TYPES), value: z.number().positive() };

const PriceRuleInput = checkDiscount(z.object({ ...Threshold, ...RuleDiscount }));
const QuantityRuleInput = checkDiscount(z.object({ ...Threshold, ...RuleDiscount }));

const ExpiryRuleInput = checkDiscount(
  z.object({ type: z.enum(EXPIRY_TYPES), value: z.int().positive(), ...RuleDiscount }),
);

const ConditionRuleInput = checkDiscount(
  z.object({ conditionCode: z.string().trim().min(1).max(100), ...RuleDiscount }),
);

const Rules = <T extends z.ZodType>(rule: T) => z.array(rule).max(50).default([]);

const list = () => Ids.default([]);

/** Who buys and who brokers: each list empty holds for anyone. */
const Audience = z.object({
  customerIds: list(),
  customerTagIds: list(),
  customerExcludeTagIds: list(),
  customerSegmentIds: list(),
  companyIds: list(),
  companyTagIds: list(),
  companyExcludeTagIds: list(),
  companySegmentIds: list(),
  userIds: list(),
  brokerCustomerIds: list(),
  brokerCustomerTagIds: list(),
  brokerCustomerExcludeTagIds: list(),
  brokerCustomerSegmentIds: list(),
  brokerCompanyIds: list(),
  brokerCompanyTagIds: list(),
  brokerCompanyExcludeTagIds: list(),
  brokerCompanySegmentIds: list(),
  brokerUserIds: list(),
});

export const AUDIENCE_FIELDS = Audience.keyof().options;

/** Where a plan holds: each empty or null holds everywhere. */
const PlanPlace = {
  priority: z.enum(PLAN_PRIORITIES).nullable().default(null),
  departmentIds: list(),
  branchIds: list(),
  boardId: Id.nullable().default(null),
  pipelineId: Id.nullable().default(null),
  stageId: Id.nullable().default(null),
};

/** A pricing plan as a member saves it. */
export const PlanInput = z
  .object({
    name: Name,
    status: z.enum(PLAN_STATUSES).default('active'),
    type: z.enum(PLAN_TYPES).default('fixed'),
    value: z.number().default(0),
    priceAdjustType: z.enum(PRICE_ADJUST_TYPES).default('none'),
    priceAdjustFactor: z.int().min(0).max(9).default(0),
    bonusProductId: Id.nullable().default(null),
    applyType: z.enum(APPLY_TYPES).default('product'),
    productIds: list(),
    excludeProductIds: list(),
    bundles: z.array(Ids.min(1)).max(100).default([]),
    categoryIds: list(),
    excludeCategoryIds: list(),
    tagIds: list(),
    excludeTagIds: list(),
    segmentIds: list(),
    ...Audience.shape,
    startDate: z.coerce.date().nullable().default(null),
    endDate: z.coerce.date().nullable().default(null),
    ...PlanPlace,
    priceRules: Rules(PriceRuleInput),
    quantityRules: Rules(QuantityRuleInput),
    expiryRules: Rules(ExpiryRuleInput),
    conditionRules: Rules(ConditionRuleInput).refine(
      (rules) => new Set(rules.map((rule) => rule.conditionCode)).size === rules.length,
      'A condition has more than one discount',
    ),
    activeWindows: Windows.default([]),
    closedDates: ClosedDates.default([]),
    scheduleMoment: Moment.default('checkout'),
  })
  .refine((plan) => plan.type !== 'percentage' || (plan.value >= 0 && plan.value <= 100), {
    message: 'A percent is from 0 to 100',
    path: ['value'],
  })
  .refine((plan) => plan.type !== 'bonus' || plan.bonusProductId, {
    message: 'Choose the bonus product',
    path: ['bonusProductId'],
  })
  // Public and base prices are worked out ahead of a purchase, so they can't follow a clock.
  .refine((plan) => !plan.priority || !plan.activeWindows.length, {
    message: 'A scheduled plan cannot have a priority',
    path: ['priority'],
  })
  .refine((plan) => !plan.startDate || !plan.endDate || plan.startDate < plan.endDate, {
    message: 'The end comes after the start',
    path: ['endDate'],
  });

export type PlanInput = z.infer<typeof PlanInput>;

export const PlanRow = createSelectSchema(pricingPlans, {
  bundles: z.array(z.array(z.string())),
  priceRules: z.array(PriceRuleInput),
  quantityRules: z.array(QuantityRuleInput),
  expiryRules: z.array(ExpiryRuleInput),
  conditionRules: z.array(ConditionRuleInput),
  activeWindows: z.array(ActiveWindowInput),
}).omit({ orgId: true });

export const FixedValueRow = createSelectSchema(pricingFixedValues).omit({ orgId: true });

/** A fixed price for one product of a `fixed` plan. */
export const FixedValueInput = z.object({
  productId: Id,
  newPrice: z.int().min(0).max(1e11),
});

const Party = z.object({ type: z.enum(['customer', 'company', 'user']), id: Id });

/** A line to price: a unit price in the smallest unit, and how many. */
const PricedItemInput = z.object({
  itemId: Id,
  productId: Id,
  quantity: z.number().positive().max(1e9),
  price: z.int().min(0).max(1e11),
  manufacturedAt: z.coerce.date().optional(),
  conditionCode: z.string().trim().min(1).max(100).optional(),
});

/** A purchase to price, as `pricing.check` and the POS client send it. */
export const CheckInput = z.object({
  prioritizeRule: z.enum(['exclude', 'only']).default('exclude'),
  date: z.coerce.date().optional(),
  orderCreatedAt: z.coerce.date().optional(),
  totalAmount: z.int().min(0).max(1e13).default(0),
  branchId: Id.optional(),
  departmentId: Id.optional(),
  boardId: Id.optional(),
  pipelineId: Id.optional(),
  stageId: Id.optional(),
  customer: Party.optional(),
  broker: Party.optional(),
  items: z.array(PricedItemInput).max(500),
});

const Reason = z.object({
  planId: z.string(),
  planName: z.string(),
  kind: z.enum(['discount', 'bonus']),
  value: z.number(),
  posBase: z.boolean(),
  window: ActiveWindowInput.nullable(),
  matchedMoment: z.enum(['checkout', 'orderCreated']).nullable(),
});

export const LinePricingRow = z.object({
  itemId: z.string(),
  type: z.string(),
  value: z.number(),
  bonusProductIds: z.array(z.string()),
  reasons: z.array(Reason),
});

/** A time on the organisation's clock, as a member types one. */
const LocalTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'YYYY-MM-DDTHH:mm');

/** Where a sale to try is made: anywhere, at a POS, or as a deal in a pipeline. */
const TryPlace = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('anywhere'), branchId: Id.optional(), departmentId: Id.optional() }),
  z.object({ kind: z.literal('pos'), posId: Id }),
  z.object({
    kind: z.literal('deal'),
    pipelineId: Id,
    stageId: Id.optional(),
    branchId: Id.optional(),
    departmentId: Id.optional(),
  }),
]);

/** A plan as it is being edited, and a sale to price with it, as if it were saved and active. */
export const PreviewInput = z.object({
  /** The saved plan the draft stands in for; none for a new one. */
  planId: Id.optional(),
  plan: PlanInput,
  where: TryPlace.default({ kind: 'anywhere' }),
  customer: Party.optional(),
  broker: Party.optional(),
  /** The checkout on the organisation's clock; now when missing. */
  at: LocalTime.optional(),
  /** When the order or deal began; missing means at checkout. */
  orderCreatedAt: LocalTime.optional(),
  items: z
    .array(
      z.object({
        productId: Id,
        quantity: z.number().positive().max(1e9),
        manufacturedAt: z.coerce.date().optional(),
        conditionCode: z.string().trim().min(1).max(100).optional(),
      }),
    )
    .max(50)
    .default([]),
});

/** What keeps the plan from pricing the sale. */
export const PREVIEW_BLOCKS = [
  /** Its start and end dates are around another day. */
  'dates',
  /** It holds in other branches, departments, boards, pipelines or stages. */
  'place',
  /** A POS base price prices only at a POS, a pipeline base price only in deals. */
  'priority',
  /** A pipeline base price that names no branch, department, board or pipeline. */
  'basePlace',
  'buyer',
  'broker',
  /** The time is outside its windows. */
  'schedule',
] as const;

const Bonus = z.object({ productId: z.string(), name: z.string(), quantity: z.number() });

export const PreviewRow = z.object({
  /** The plan's own status: a draft or archived plan gives this once active. */
  active: z.boolean(),
  blocks: z.array(z.enum(PREVIEW_BLOCKS)),
  /** The checkout, and the zone its time was read in. */
  at: z.date(),
  timeZone: z.string(),
  /** The window the sale fell in, for a scheduled plan. */
  window: ActiveWindowInput.nullable(),
  lines: z.array(
    z.object({
      /** The item's place in the sale, from 0. */
      itemId: z.string(),
      productId: z.string(),
      name: z.string(),
      quantity: z.number(),
      /** Core's price. */
      listPrice: z.number(),
      /** The price where the sale is: with the base price plans there. */
      price: z.number(),
      /** The base price plans in `price`. */
      basePlans: z.array(z.string()),
      /** Whether the plan prices this product. */
      inPlan: z.boolean(),
      /** What the plan takes off each unit; for a base price plan, off core's price. */
      planDiscount: z.number(),
      planBonus: z.array(Bonus),
      /** What every plan together takes off each unit of `price` at checkout. */
      discount: z.number(),
      bonus: z.array(Bonus),
      reasons: z.array(Reason),
    }),
  ),
});

/** Where a plan holds, as it is being edited. */
export const ReachInput = z.object(PlanPlace);

export const ScheduleStatusInput = z.object({
  productIds: Ids.min(1),
  branchId: Id.optional(),
  departmentId: Id.optional(),
  customer: Party.optional(),
  checkout: z.coerce.date().optional(),
  orderCreatedAt: z.coerce.date().optional(),
});
