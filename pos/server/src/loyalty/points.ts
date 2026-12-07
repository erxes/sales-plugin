import { ORPCError } from '@orpc/server';
import {
  paymentWallet,
  type PosSpend,
  PosSpendAnswer,
  type PosSpendLimit,
  PosSpendLimitAnswer,
} from '@sales/api/pos-client';
import type { z } from 'zod';
import { callSales, needsInternet } from '#/configs/cloud.ts';
import { logger } from '#/logger.ts';
import { type OrderDetail, paidSum } from '#/orders/queries.ts';
import type { Till } from '#/orders/save.ts';
import type { PaidAmount } from '#/orders/shapes.ts';

// Paying with the buyer's points. Erxes keeps the balances and each wallet's spending rules, so
// the till asks the sales API what an order may pay, and erxes takes the points as the cashier
// takes the payment: two tills never spend the same points. Needs the internet.

/** Whether the payment pays with a wallet's points rather than money. */
export const paysWithPoints = (payment: Pick<PaidAmount, 'type'>) =>
  paymentWallet(payment.type) !== null;

/** What the payments pay with the type. */
const paidWith = (payments: PaidAmount[], type: string) =>
  payments.filter((paid) => paid.type === type).reduce((sum, paid) => sum + paid.amount, 0);

/** The order as the sales API reads its spending: whose points, the total, the payment type. */
const spendingOf = (order: OrderDetail, type: string): z.input<typeof PosSpendLimit> => {
  if (!order.buyerType || !order.buyerId) {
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
 * How much more of the order the type's wallet may pay, and the buyer's balance in it: what the
 * wallet's rules allow, less what the order already pays with it, up to what is left to pay.
 */
export const pointsLimit = async (till: Till, order: OrderDetail, type: string) => {
  const limit = await online(
    callSales(till.token, '/loyalty/spend-limit', PosSpendLimitAnswer, spendingOf(order, type)),
  );

  const left = order.totalAmount - paidSum(order);
  const more = limit.maxAmount - paidWith(order.paidAmounts, type);

  return { ...limit, maxAmount: Math.max(0, Math.min(more, left)) };
};

/** Sets what erxes holds for the order's payments with the type: all of them, `amount`. */
const spend = (till: Till, order: OrderDetail, type: string, amount: number) => {
  const body: z.input<typeof PosSpend> = {
    ...spendingOf(order, type),
    orderClientId: order.id,
    amount,
  };

  return online(callSales(till.token, '/loyalty/spend', PosSpendAnswer, body));
};

/** The points payment types among the payments. */
const pointsTypes = (payments: PaidAmount[]) => [
  ...new Set(payments.filter(paysWithPoints).map((paid) => paid.type)),
];

/**
 * Takes the points payments in erxes as the cashier takes them: all the order would pay with each
 * wallet. Erxes refusing (the wallet's rules, the buyer's balance, another till took them) or no
 * internet refuses the payment.
 */
export const takePoints = (till: Till, order: OrderDetail, adding: PaidAmount[]) =>
  Promise.all(
    pointsTypes(adding).map((type) =>
      spend(till, order, type, paidWith(order.paidAmounts, type) + paidWith(adding, type)),
    ),
  );

/**
 * Gives back the points the order's payments took, as the cashier clears, cancels or edits them
 * away: each wallet `kept` no longer pays with, to the buyer who paid. Without the internet erxes
 * gives them back once the order is pushed, or a week later when it never is.
 */
export const givePointsBack = (till: Till, order: OrderDetail, kept: PaidAmount[] = []) => {
  const still = new Set(pointsTypes(kept));

  return Promise.all(
    pointsTypes(order.paidAmounts)
      .filter((type) => !still.has(type))
      .map((type) => spend(till, order, type, 0)),
  ).catch((error: unknown) => {
    logger.warn({ err: error, orderId: order.id }, 'points payments wait to be given back');
  });
};

/**
 * Refuses a return that gives points back as money: erxes gives the points back to their wallet
 * when it takes the return, so what each wallet paid goes back as it was.
 */
export const checkPointsReturned = (order: OrderDetail, back: PaidAmount[]) => {
  const types = new Set(
    [...order.paidAmounts, ...back].filter(paysWithPoints).map((one) => one.type),
  );

  if ([...types].some((type) => paidWith(back, type) !== paidWith(order.paidAmounts, type))) {
    throw new ORPCError('BAD_REQUEST', { message: 'Оноогоор төлсөн дүнг оноогоор нь буцаана' });
  }
};
