import { useTranslation } from 'react-i18next';

// The words for a pricing plan's choices; the values are the API's (`api/src/db/schema/pricing.ts`).

export const PLAN_STATUSES = ['active', 'draft', 'archived', 'completed'] as const;

/** The plan's own discount, most used first. */
export const PLAN_TYPES = ['percentage', 'subtraction', 'fixed', 'bonus', 'default'] as const;
export const RULE_DISCOUNT_TYPES = ['default', 'percentage', 'subtraction', 'bonus'] as const;
export const PRICE_ADJUST_TYPES = ['round', 'floor', 'ceil', 'endsWith9'] as const;
export const PRIORITIES = ['none', 'public', 'posBase', 'pipelineBase'] as const;
export const APPLY_TYPES = ['product', 'category', 'tag', 'segment', 'bundle'] as const;
export const RULE_TYPES = ['minimum', 'exact', 'every'] as const;
export const EXPIRY_TYPES = ['hour', 'day', 'week', 'month', 'year'] as const;
export const SCHEDULE_MOMENTS = ['checkout', 'orderCreated', 'either'] as const;
export const WINDOW_TYPES = ['daily', 'weekly', 'monthly', 'yearly'] as const;

/** Rounding to 10 to the power of each: one whole unit up to a million. */
export const ADJUST_FACTORS = [0, 1, 2, 3, 4, 5, 6] as const;

const useChoiceLabels = () => {
  const { t } = useTranslation('sales');

  return {
    status: {
      active: t('plan-active', 'Active'),
      draft: t('plan-draft', 'Draft'),
      archived: t('plan-archived', 'Archived'),
      completed: t('plan-completed', 'Completed'),
    },
    type: {
      default: t('plan-type-default', 'Rules only'),
      fixed: t('plan-type-fixed', 'Fixed price'),
      subtraction: t('plan-type-subtraction', 'Amount off'),
      percentage: t('plan-type-percentage', 'Percent off'),
      bonus: t('plan-type-bonus', 'Bonus product'),
    },
    ruleType: {
      default: t('rule-discount-default', "The plan's discount"),
      subtraction: t('plan-type-subtraction', 'Amount off'),
      percentage: t('plan-type-percentage', 'Percent off'),
      bonus: t('plan-type-bonus', 'Bonus product'),
    },
    adjust: {
      none: t('adjust-none', 'As it is'),
      round: t('adjust-round', 'Round'),
      floor: t('adjust-floor', 'Round down'),
      ceil: t('adjust-ceil', 'Round up'),
      endsWith9: t('adjust-ends-with-9', 'Ends with 9'),
    },
    priority: {
      none: t('priority-checkout', 'At checkout'),
      public: t('priority-public', 'Public price'),
      posBase: t('priority-pos-menu', 'POS menu price'),
      pipelineBase: t('priority-deal-base', 'Deal base price'),
    },
    applyType: {
      product: t('apply-product', 'Products'),
      category: t('apply-category', 'Categories'),
      bundle: t('apply-bundle', 'Bundles'),
      segment: t('apply-segment', 'Product views'),
      tag: t('apply-tag', 'Tags'),
    },
  };
};

const useHints = () => {
  const { t } = useTranslation('sales');

  return {
    typeHint: {
      percentage: t('plan-type-percentage-hint', 'A percent off each unit.'),
      subtraction: t('plan-type-subtraction-hint', 'An amount off each unit.'),
      fixed: t('plan-type-fixed-hint', 'Each product sells at a price set for it.'),
      bonus: t('plan-type-bonus-hint', 'A product given free with each line.'),
      default: t('plan-type-default-hint', 'Nothing of its own: its conditions give.'),
    },
    priorityHint: {
      none: t(
        'priority-checkout-hint',
        "Comes off a deal's or POS order's lines as they are priced.",
      ),
      public: t(
        'priority-public-hint',
        'Comes off at checkout too, and is the price products show.',
      ),
      posBase: t(
        'priority-pos-menu-hint',
        'Changes the menu prices of the POS it reaches, at their next sync, for everyone.',
      ),
      pipelineBase: t(
        'priority-deal-base-hint',
        'The price a product takes when it is added to a deal where the plan holds, for everyone.',
      ),
    },
  };
};

const useRuleLabels = () => {
  const { t } = useTranslation('sales');

  return {
    threshold: {
      minimum: t('rule-minimum', 'At least'),
      exact: t('rule-exact', 'Exactly'),
      every: t('rule-every', 'Every'),
    },
    expiry: {
      hour: t('hours', 'Hours'),
      day: t('days', 'Days'),
      week: t('weeks', 'Weeks'),
      month: t('months', 'Months'),
      year: t('years', 'Years'),
    },
    moment: {
      checkout: t('moment-checkout', 'At checkout'),
      orderCreated: t('moment-order-created', 'When the order started'),
      either: t('moment-either', 'Either'),
    },
    window: {
      daily: t('window-daily', 'Every day'),
      weekly: t('window-weekly', 'Days of the week'),
      monthly: t('window-monthly', 'Days of the month'),
      yearly: t('window-yearly', 'Dates of the year'),
    },
  };
};

export const usePricingLabels = () => ({ ...useChoiceLabels(), ...useHints(), ...useRuleLabels() });
