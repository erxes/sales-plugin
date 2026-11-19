import { useTranslation } from 'react-i18next';

// The words for a pricing plan's choices; the values are the API's (`api/src/db/schema/pricing.ts`).

export const PLAN_STATUSES = ['active', 'draft', 'archived', 'completed'] as const;
export const PLAN_TYPES = ['default', 'fixed', 'subtraction', 'percentage', 'bonus'] as const;
export const RULE_DISCOUNT_TYPES = ['default', 'subtraction', 'percentage', 'bonus'] as const;
export const PRICE_ADJUST_TYPES = ['none', 'round', 'floor', 'ceil', 'endsWith9'] as const;
export const PRIORITIES = ['none', 'public', 'posBase', 'pipelineBase'] as const;
export const APPLY_TYPES = ['product', 'category', 'bundle', 'segment', 'tag'] as const;
export const RULE_TYPES = ['minimum', 'exact', 'every'] as const;
export const EXPIRY_TYPES = ['hour', 'day', 'week', 'month', 'year'] as const;
export const SCHEDULE_MOMENTS = ['checkout', 'orderCreated', 'either'] as const;
export const WINDOW_TYPES = ['daily', 'weekly', 'monthly', 'yearly'] as const;

export const usePricingLabels = () => {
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
      none: t('priority-none', 'None'),
      public: t('priority-public', 'Public price'),
      posBase: t('priority-pos-base', 'POS base price'),
      pipelineBase: t('priority-pipeline-base', 'Pipeline base price'),
    },
    applyType: {
      product: t('apply-product', 'Products'),
      category: t('apply-category', 'Categories'),
      bundle: t('apply-bundle', 'Bundles'),
      segment: t('apply-segment', 'Product views'),
      tag: t('apply-tag', 'Tags'),
    },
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
