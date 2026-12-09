import { ORPCError } from '@orpc/server';
import {
  paymentProgram,
  type PosSpendCheck,
  PosSpendCheckAnswer,
  type PosSpendLimit,
  PosSpendLimitAnswer,
} from '@sales/api/pos-client';
import type { z } from 'zod';
import { callSales, needsInternet } from '#/configs/cloud.ts';
import { type OrderDetail, paidSum } from '#/orders/queries.ts';
import type { Till } from '#/orders/save.ts';
import type { PaidAmount } from '#/orders/shapes.ts';

// Paying with the buyer's points. Erxes keeps the balances, and sales the least balance and share
// of each programme's payment type, so the till asks the sales API what an order may pay and
// checks a payment before it takes it; erxes takes the points once the paid order is pushed.
// Needs the internet.

/** Whether the payment pays with a programme's points rather than money. */
export const paysWithPoints = (payment: Pick<PaidAmount, 'type'>) =>
  paymentProgram(payment.type) !== null;

/** What the payments pay with the type. */
const paidWith = (payments: PaidAmount[], type: string) =>
  payments.filter((paid) => paid.type === type).reduce((sum, paid) => sum + paid.amount, 0);

/** The order as the sales API reads its spending: whose points, the total, the payment type. */
const spendingOf = (order: OrderDetail, type: string): z.input<typeof PosSpendLimit> => {
  // A customer or company holds points; a team member buying holds none.
  if (!order.buyerId || (order.buyerType !== 'customer' && order.buyerType !== 'company')) {
    throw new ORPCError('BAD_REQUEST', { message: 'Оноогоор төлөхөд харилцагч сонгоно уу' });
  }

  return {
    ownerType: order.buyerType,
    ownerId: order.buyerId,
    paymentType: type,
    totalAmount: order.totalAmount,
    orderClientId: order.id,
  };
};

const online = <T>(call: Promise<T>) =>
  needsInternet(call, 'Оноогоор төлөхөд интернэт хэрэгтэй: холболтоо шалгаад дахин оролдоно уу');

/**
 * How much more of the order the type's programme may pay, and the buyer's balance in it: what
 * the type's rules allow, less what the order already pays with it, up to what is left to pay.
 */
export const pointsLimit = async (till: Till, order: OrderDetail, type: string) => {
  const limit = await online(
    callSales(till.token, '/loyalty/spend-limit', PosSpendLimitAnswer, spendingOf(order, type)),
  );

  const left = order.totalAmount - paidSum(order);
  const more = limit.maxAmount - paidWith(order.paidAmounts, type);

  return { ...limit, maxAmount: Math.max(0, Math.min(more, left)) };
};

/**
 * Refuses points payments the type's rules or the buyer's balance don't allow, checking all the
 * order would pay with each programme as its push will, so erxes takes what the till took.
 */
export const checkPointsPayments = async (till: Till, order: OrderDetail, adding: PaidAmount[]) => {
  const types = [...new Set(adding.filter(paysWithPoints).map((paid) => paid.type))];

  await Promise.all(
    types.map((type) => {
      const body: z.input<typeof PosSpendCheck> = {
        ...spendingOf(order, type),
        amount: paidWith(order.paidAmounts, type) + paidWith(adding, type),
      };

      return online(callSales(till.token, '/loyalty/spend-check', PosSpendCheckAnswer, body));
    }),
  );
};

/**
 * Refuses a return that gives points back as money: erxes gives the points back to their
 * programme when it takes the return, so what each programme paid goes back as it was.
 */
export const checkPointsReturned = (order: OrderDetail, back: PaidAmount[]) => {
  const types = new Set(
    [...order.paidAmounts, ...back].filter(paysWithPoints).map((one) => one.type),
  );

  if ([...types].some((type) => paidWith(back, type) !== paidWith(order.paidAmounts, type))) {
    throw new ORPCError('BAD_REQUEST', { message: 'Оноогоор төлсөн дүнг оноогоор нь буцаана' });
  }
};
