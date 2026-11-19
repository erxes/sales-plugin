import type { Product } from '@erxes/core-contract';
import type { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { posFor } from '#/modules/pos/pos.service.ts';
import { orgCurrency } from '#/modules/deals/catalog.ts';
import { checkPricing } from './check.ts';
import { scheduleStatus } from './scheduleStatus.ts';
import { CheckInput, ScheduleStatusInput } from './schemas.ts';

// What a POS client asks of pricing, for its own POS's branch and department.

type PosPlace = { branchId: string | null; departmentId: string | null };

/**
 * Core's products at the POS's prices: its POS base plans baked in, never below zero. Sync
 * does it once, so checkout prices only the rest.
 */
export const withPosBase = async (
  orgId: string,
  pos: PosPlace,
  currency: string,
  products: Product[],
): Promise<Product[]> => {
  if (!products.length) return products;

  const pricing = await checkPricing(orgId, {
    prioritizeRule: 'only',
    totalAmount: 0,
    currency,
    branchId: pos.branchId,
    departmentId: pos.departmentId,
    items: products.map((product) => ({
      itemId: product.id,
      productId: product.id,
      quantity: 1,
      price: product.price,
    })),
  });

  const discounts = new Map(pricing.map((line) => [line.itemId, line.value]));

  return products.map((product) => ({
    ...product,
    price: Math.max(0, product.price - (discounts.get(product.id) ?? 0)),
  }));
};

/** A purchase on the till, priced as checkout does: what the POS base plans left. */
export const PosCheck = CheckInput.omit({
  prioritizeRule: true,
  branchId: true,
  departmentId: true,
  boardId: true,
  pipelineId: true,
  stageId: true,
});

export const PosScheduleQuery = ScheduleStatusInput.omit({ branchId: true, departmentId: true });

const placeOf = (orgId: string, posId: string) => withOrg(orgId, (tx) => posFor(tx, posId));

export const posCheck = async (orgId: string, posId: string, input: z.infer<typeof PosCheck>) => {
  const pos = await placeOf(orgId, posId);

  return checkPricing(orgId, {
    ...input,
    prioritizeRule: 'exclude',
    currency: await orgCurrency(orgId),
    branchId: pos.branchId,
    departmentId: pos.departmentId,
  });
};

/** The POS's scheduled plans for these products: open, closed, and when that changes. */
export const posScheduleStatus = async (
  orgId: string,
  posId: string,
  input: z.infer<typeof PosScheduleQuery>,
) => {
  const pos = await placeOf(orgId, posId);

  return scheduleStatus(orgId, {
    ...input,
    branchId: pos.branchId ?? undefined,
    departmentId: pos.departmentId ?? undefined,
  });
};
