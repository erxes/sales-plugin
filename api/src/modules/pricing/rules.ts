import type {
  ExpiryRule,
  PriceRule,
  pricingPlans,
  QuantityRule,
  RULE_TYPES,
} from '#/db/schema/pricing.ts';

// What a plan and its rules take off one unit's price. Prices and discounts are in the
// currency's smallest unit; `unit` is how many of those make one whole unit (₮1 = 100).

type Plan = typeof pricingPlans.$inferSelect;

type Discount = { discountType: string; discountValue: number };

export type Adjust = {
  priceAdjustType: Plan['priceAdjustType'];
  priceAdjustFactor: number;
};

/** One line being priced: a unit price and how many. */
export interface PricedItem {
  itemId: string;
  productId: string;
  quantity: number;
  price: number;
  /** When the product was made, for expiry rules. */
  manufacturedAt?: Date;
  /** The core product condition the line is sold under. */
  conditionCode?: string;
}

/** What a gate (price, quantity or expiry rules) gives a line. */
export interface RuleOutcome {
  passed: boolean;
  type: string;
  value: number;
  bonusProducts: string[];
}

/** The discount of `type` and `value` on `price`: `fixed` is the price it sells at. */
export const discountOf = (type: string, value: number, price: number) => {
  switch (type) {
    case 'fixed':
      return price - value;
    case 'subtraction':
      return value;
    case 'percentage':
      return Math.floor(price * (value / 100));
    default:
      return 0;
  }
};

/**
 * The discount that leaves `price` rounded as `adjust` says, to 10^factor whole units:
 * `endsWith9` sells at one unit under the rounded-down price (₮12,345 → ₮12,299 at factor 2).
 */
export const adjusted = (price: number, discount: number, adjust: Adjust, unit: number) => {
  const step = 10 ** adjust.priceAdjustFactor * unit;
  const after = price - discount;

  switch (adjust.priceAdjustType) {
    case 'round':
      return price - Math.round(after / step) * step;
    case 'floor':
      return price - Math.floor(after / step) * step;
    case 'ceil':
      return price - Math.ceil(after / step) * step;
    case 'endsWith9':
      return price - Math.floor(after / step) * step + unit;
    default:
      return discount;
  }
};

const holds = (rule: { type: (typeof RULE_TYPES)[number]; value: number }, value: number) =>
  rule.type === 'exact' ? value === rule.value : value >= rule.value;

const ruleDiscount = (rule: Discount & Adjust, price: number, defaultValue: number, unit: number) =>
  adjusted(
    price,
    rule.discountType === 'default'
      ? defaultValue
      : discountOf(rule.discountType, rule.discountValue, price),
    rule,
    unit,
  );

/** A gate without rules lets every line through and gives nothing. */
const open = (): RuleOutcome => ({ passed: true, type: '', value: 0, bonusProducts: [] });

/** Holds when the purchase's total meets a rule; the best of those gives. */
export const priceOutcome = (
  rules: PriceRule[],
  item: PricedItem,
  totalAmount: number,
  defaultValue: number,
  unit: number,
): RuleOutcome => {
  if (!rules.length) return open();

  const outcome: RuleOutcome = { passed: false, type: '', value: 0, bonusProducts: [] };

  for (const rule of rules.filter((each) => holds(each, totalAmount))) {
    outcome.passed = true;

    if (rule.discountType === 'bonus') {
      if (rule.bonusProductId) {
        outcome.type = 'bonus';
        outcome.bonusProducts.push(rule.bonusProductId);
      }

      continue;
    }

    const value = ruleDiscount(rule, item.price, defaultValue, unit);

    if (value > outcome.value) Object.assign(outcome, { type: rule.discountType, value });
  }

  return outcome;
};

/**
 * Holds when the line's quantity meets a rule (fractional quantities as they are). `every`
 * discounts the whole multiples of its value only, and gives one bonus per multiple.
 */
export const quantityOutcome = (
  rules: QuantityRule[],
  item: PricedItem,
  defaultValue: number,
  unit: number,
): RuleOutcome => {
  if (!rules.length) return open();

  const outcome: RuleOutcome = { passed: false, type: '', value: 0, bonusProducts: [] };

  for (const rule of rules.filter((each) => holds(each, item.quantity))) {
    outcome.passed = true;

    const multiples = rule.type === 'every' ? Math.floor(item.quantity / rule.value) : 1;

    if (rule.discountType === 'bonus') {
      if (rule.bonusProductId) {
        outcome.type = 'bonus';
        outcome.bonusProducts.push(
          ...Array.from({ length: multiples }, () => rule.bonusProductId ?? ''),
        );
      }

      continue;
    }

    let value =
      rule.discountType === 'default'
        ? defaultValue
        : discountOf(rule.discountType, rule.discountValue, item.price);

    if (rule.type === 'every') {
      value = Math.floor((value * multiples * rule.value) / item.quantity);
    }

    value = adjusted(item.price, value, rule, unit);

    if (value > outcome.value) Object.assign(outcome, { type: rule.discountType, value });
  }

  return outcome;
};

const UNIT_MS: Record<ExpiryRule['type'], number> = {
  hour: 3_600_000,
  day: 86_400_000,
  week: 7 * 86_400_000,
  month: 0,
  year: 0,
};

/** The moment a product made at `madeAt` is `value` `type`s old. */
const agedAt = (madeAt: Date, rule: ExpiryRule) => {
  if (rule.type === 'month' || rule.type === 'year') {
    const at = new Date(madeAt);

    at.setUTCMonth(at.getUTCMonth() + rule.value * (rule.type === 'year' ? 12 : 1));

    return at;
  }

  return new Date(madeAt.getTime() + rule.value * UNIT_MS[rule.type]);
};

/** Holds when the product is older than a rule says, read against `now`. */
export const expiryOutcome = (
  rules: ExpiryRule[],
  item: PricedItem,
  defaultValue: number,
  unit: number,
  now: Date,
): RuleOutcome => {
  if (!rules.length) return open();

  const outcome: RuleOutcome = { passed: false, type: '', value: 0, bonusProducts: [] };
  const madeAt = item.manufacturedAt;

  if (!madeAt) return outcome;

  for (const rule of rules.filter((each) => now > agedAt(madeAt, each))) {
    outcome.passed = true;

    if (rule.discountType === 'bonus') {
      if (rule.bonusProductId) {
        outcome.type = 'bonus';
        outcome.bonusProducts.push(rule.bonusProductId);
      }

      continue;
    }

    const value = ruleDiscount(rule, item.price, defaultValue, unit);

    if (value > outcome.value) Object.assign(outcome, { type: rule.discountType, value });
  }

  return outcome;
};

/**
 * A plan's outcome on a line once every gate holds: the bonuses any gate gives, else the best
 * discount a gate gives, else the plan's own discount and bonus product. Null when a gate fails.
 */
export const planOutcome = (
  plan: Plan,
  outcomes: RuleOutcome[],
  defaultValue: number,
): Omit<RuleOutcome, 'passed'> | null => {
  if (outcomes.some((outcome) => !outcome.passed)) return null;

  // A gate's bonus stands even when one of its other rules discounts more.
  const bonusProducts = outcomes.flatMap((outcome) => outcome.bonusProducts);

  if (bonusProducts.length) return { type: 'bonus', value: 0, bonusProducts };

  const best = outcomes
    .filter((outcome) => outcome.type && outcome.type !== 'bonus')
    .reduce<RuleOutcome | null>((top, each) => (!top || each.value > top.value ? each : top), null);

  if (best) return { type: best.type, value: best.value, bonusProducts: [] };

  return {
    type: plan.type,
    value: defaultValue,
    bonusProducts: plan.bonusProductId ? [plan.bonusProductId] : [],
  };
};

/** How many smallest units make one whole unit of the currency (₮ and $: 100, ¥: 1). */
export const unitOf = (currency: string) => {
  const digits =
    new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 2;

  return 10 ** digits;
};

/** An amount in the currency's smallest unit as a member reads it: 10000000 in MNT is MNT 100,000.00. */
export const moneyText = (amount: number, currency: string) =>
  new Intl.NumberFormat('en', { style: 'currency', currency }).format(amount / unitOf(currency));
