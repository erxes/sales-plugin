import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import { EVENTS } from '#/core.ts';
import { publishEvent, subjectOf } from '#/db/core-functions.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { queueDealReceipt } from '#/modules/ebarimt/deal-receipts.ts';
import { labelsInPipeline } from '#/modules/labels/labels.ts';
import { assertStageAllows, stageFor } from '#/modules/pipelines/visibility.ts';
import { assertTeamRefs } from '#/modules/teams/teams.service.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import type { FollowUp } from '#/orpc.ts';
import { assertContacts, orgCurrency, useProducts } from './catalog.ts';
import { applyDefaultTick, dealColumns, lastOrder, notifyAssigned } from './deals.service.ts';
import { refreshTotals } from './lines.service.ts';
import { nextNumber } from './numbering.ts';
import { prepareLines, type PreparedLine } from './prepare.ts';
import type { CreateDeal } from './schemas.ts';

type CreateInput = z.infer<typeof CreateDeal>;
/** Writes the deal and its lines; the caller has checked contacts and products with core. */
export const insertDeal = async (
  tx: Tx,
  member: PluginMember,
  input: Omit<CreateInput, 'lines'>,
  lines: PreparedLine[],
  currency: string,
) => {
  const { stage, pipeline } = await stageFor(tx, member, input.stageId);

  assertStageAllows(member, stage.canEditMemberIds, 'edit deals in');
  await assertTeamRefs(tx, input, ...lines);

  if (input.parentId) {
    const [parent] = await tx
      .select({ id: deals.id })
      .from(deals)
      .where(eq(deals.id, input.parentId));

    if (!parent) throw new ORPCError('BAD_REQUEST', { message: 'No such parent deal' });
  }

  const [deal] = await tx
    .insert(deals)
    .values({
      ...input,
      labelIds: await labelsInPipeline(tx, pipeline.id, input.labelIds),
      orgId: member.orgId,
      initialStageId: stage.id,
      number: await nextNumber(tx, pipeline.id),
      order: await lastOrder(tx, stage.id),
      currency,
      createdBy: member.userId,
      watcherIds: [member.userId],
    })
    .returning();

  if (!deal) throw new ORPCError('INTERNAL_SERVER_ERROR');

  if (lines.length) {
    await tx
      .insert(dealLines)
      .values(
        lines.map((line, order) => ({ ...line, order, orgId: member.orgId, dealId: deal.id })),
      );
    await refreshTotals(tx, deal.id);
  }

  await applyDefaultTick(tx, deal.id, stage);
  await publishEvent(tx, {
    type: EVENTS.dealCreated,
    payload: { dealId: deal.id, name: deal.name, stageId: stage.id, pipelineId: pipeline.id },
    subject: subjectOf(deal),
    summary: `Deal ${deal.name} created`,
    link: `/sales/deals?deal=${deal.id}`,
    actorUserId: member.userId,
    entity: { type: 'deal', id: deal.id },
  });
  await notifyAssigned(tx, member, deal, []);

  const [created] = await tx.select(dealColumns).from(deals).where(eq(deals.id, deal.id));

  if (!created) throw new ORPCError('INTERNAL_SERVER_ERROR');

  return created;
};

/** Checks with core first, then writes in one transaction. */
export const createDeal = async (
  member: PluginMember,
  inOrg: <T>(fn: (tx: Tx, afterCommit: (work: FollowUp) => void) => Promise<T>) => Promise<T>,
  { lines, ...input }: CreateInput,
) => {
  const { pipeline } = await withOrg(member.orgId, (tx) => stageFor(tx, member, input.stageId));
  const currency = await orgCurrency(member.orgId);

  await assertContacts(member.orgId, input);

  const prepared = await prepareLines(member.orgId, pipeline, lines, currency);

  return inOrg(async (tx, afterCommit) => {
    const deal = await insertDeal(tx, member, input, prepared, currency);
    const productIds = prepared.flatMap((line) => (line.productId ? [line.productId] : []));

    if (productIds.length) afterCommit(() => useProducts(member.orgId, productIds));

    await queueDealReceipt(tx, member, deal, afterCommit);

    return deal;
  });
};
