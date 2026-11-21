import { ORPCError } from '@orpc/server';
import type { SpendRules } from '#/db/schema/loyalty.ts';
import { roundPoints } from '../periods.ts';

// A wallet's limits on paying with its points, the same for every channel: the paying screen's
// offer (`maxSpendMoney`) and the check before a payment (`checkSpendRules`) read them alike.

const refuse = (message: string) => new ORPCError('BAD_REQUEST', { message });

/**
 * The points a payment of `paidMoney` costs, or BAD_REQUEST with why it can't be paid.
 * `balance` is what the owner could spend on this order, including what it already took.
 */
export const checkSpendRules = ({
  rules,
  paidMoney,
  orderTotal,
  pointValue,
  balance,
}: {
  rules: SpendRules;
  paidMoney: number;
  orderTotal: number;
  pointValue: number;
  balance: number;
}) => {
  const points = roundPoints(paidMoney / (pointValue > 0 ? pointValue : 1));

  if (!points) return 0;

  if (rules.step && Math.abs(points % rules.step) > 1e-9) {
    throw refuse(`Points can only be spent in multiples of ${String(rules.step)}`);
  }

  if (rules.minBalance && balance < rules.minBalance) {
    throw refuse(`Points can be spent once the balance reaches ${String(rules.minBalance)}`);
  }

  if (rules.maxShare !== null && paidMoney > (orderTotal * rules.maxShare) / 100 + 1e-9) {
    throw refuse(`Points can pay at most ${String(rules.maxShare)}% of a sale`);
  }

  if (points > balance + 1e-9) {
    throw refuse(
      `Not enough points: ${String(roundPoints(balance))} available, ${String(points)} needed`,
    );
  }

  return points;
};

export type SpendBlock = 'frozen' | 'belowMin' | 'empty';

/**
 * The most money points may pay on an order, by the rules `checkSpendRules` enforces: whole
 * steps of points, the order's share, and a balance that has reached the minimum.
 */
export const maxSpendMoney = ({
  rules,
  orderTotal,
  pointValue,
  balance,
}: {
  rules: SpendRules;
  orderTotal: number;
  pointValue: number;
  balance: number;
}): { maxAmount: number; blocked: SpendBlock | null } => {
  const value = pointValue > 0 ? pointValue : 1;

  if (rules.minBalance && balance < rules.minBalance) return { maxAmount: 0, blocked: 'belowMin' };

  let points = Math.max(0, balance);

  if (rules.maxShare !== null)
    points = Math.min(points, (orderTotal * rules.maxShare) / 100 / value);

  if (rules.step) points = Math.floor(points / rules.step + 1e-9) * rules.step;

  // Money is whole in the smallest unit: never offer a part of one.
  const maxAmount = Math.floor(roundPoints(points * value));

  return { maxAmount, blocked: maxAmount > 0 ? null : 'empty' };
};
