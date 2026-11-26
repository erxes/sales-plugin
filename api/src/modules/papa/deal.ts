import { eq } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { deals } from '#/db/schema/deals.ts';
import { stages } from '#/db/schema/pipelines.ts';
import { papaDeliveries } from '#/db/schema/papa.ts';
import { pos, posOrders } from '#/db/schema/pos.ts';
import { logger } from '#/logger.ts';
import { actingMember } from '#/modules/deals/acting.ts';
import { moveDeal } from '#/modules/deals/move.ts';
import { makeDeliveryDeal } from '#/modules/pos/client/deals.ts';
import { runInOrg } from '#/orpc.ts';
import { dealStepOf, movesDeal } from './mapping.ts';
import { deliveryOf, updateDelivery } from './state.ts';

// A Papa delivery moves the order's delivery deal through the stages its POS names for each
// step: sent, in transit, delivered, cancelled, failed. The deal is made when Papa first holds
// the delivery (`makeDeliveryDeal`), before the till marks the order done.

/** What the move needs: the delivery, its step, the stage for it and who moves it. */
const planOf = (orgId: string, orderId: string) =>
  withOrg(orgId, async (tx) => {
    const row = await deliveryOf(tx, orderId);
    const step = row?.papaOrderId ? dealStepOf(row.status) : undefined;

    if (!row?.papaOrderId || !step || !movesDeal(row, step, row.papaOrderId)) return null;

    const [order] = await tx
      .select({ posId: posOrders.posId, userId: posOrders.userId })
      .from(posOrders)
      .where(eq(posOrders.id, orderId));

    const [till] = await tx
      .select({ deliveryConfig: pos.deliveryConfig, createdBy: pos.createdBy })
      .from(pos)
      .where(eq(pos.id, order?.posId ?? ''));

    const stageId = till?.deliveryConfig.papa?.stages?.[step];

    if (!order || !till || !stageId) return null;

    const [stage] = await tx
      .select({ pipelineId: stages.pipelineId })
      .from(stages)
      .where(eq(stages.id, stageId));

    const { pipelineId } = till.deliveryConfig;

    // A stage left from another pipeline would take the deal out of the delivery pipeline.
    if (!stage || (pipelineId && stage.pipelineId !== pipelineId)) {
      throw new Error(`The Papa "${step}" stage is not in the delivery pipeline; pick it again`);
    }

    return {
      row,
      step,
      stageId,
      papaOrderId: row.papaOrderId,
      posId: order.posId,
      userId: row.sentBy ?? order.userId ?? till.createdBy,
    };
  });

/**
 * Moves the order's delivery deal to the stage for its Papa status. Never throws: a deal that
 * can't move keeps why on the delivery (`dealError`), and the delivery goes on.
 */
export const syncDeal = async (orgId: string, orderId: string) => {
  try {
    const plan = await planOf(orgId, orderId);

    if (!plan) return;

    const dealId = await makeDeliveryDeal({ orgId, posId: plan.posId }, orderId, plan.stageId);

    if (!dealId) throw new Error("The order's delivery deal could not be made");

    const member = actingMember({ orgId, userId: plan.userId, role: 'pos' });

    await runInOrg(orgId, async (tx, afterCommit) => {
      const [deal] = await tx
        .select({ stageId: deals.stageId })
        .from(deals)
        .where(eq(deals.id, dealId));

      if (deal && deal.stageId !== plan.stageId) {
        await moveDeal(tx, member, { id: dealId, stageId: plan.stageId }, afterCommit);
      }
    });

    await updateDelivery(orgId, plan.row.id, {
      dealStep: plan.step,
      dealPapaOrderId: plan.papaOrderId,
      dealError: null,
    });
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 500);

    logger.warn({ err: error, orgId, orderId }, 'Papa delivery deal not moved');

    await withOrg(orgId, (tx) =>
      tx
        .update(papaDeliveries)
        .set({ dealError: message })
        .where(eq(papaDeliveries.orderId, orderId)),
    ).catch((failed: unknown) => {
      logger.error({ err: failed, orgId, orderId }, 'Papa deal error not kept');
    });
  }
};
