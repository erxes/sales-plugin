import { randomUUID } from 'node:crypto';
import { type PluginMember, passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { queueDealReceipt } from '#/modules/ebarimt/deal-receipts.ts';
import { queueDealErkhet } from '#/modules/erkhet/hooks.ts';
import { labelsInPipeline } from '#/modules/labels/labels.ts';
import { repriceDeal } from '#/modules/pricing/deals.ts';
import { convertWhenWon } from './move.ts';
import { assertStageAllows, stageFor } from '#/modules/pipelines/visibility.ts';
import { assertTeamRefs } from '#/modules/teams/teams.service.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import type { FollowUp } from '#/orpc.ts';
import { core } from '#/core.ts';
import { DEAL_FIELDS_TYPE } from '#/fields.ts';
import { assertContacts, orgCurrency, useProducts } from './catalog.ts';
import { fieldValues } from './properties.ts';
import { publishAssignees, publishCreated } from './activity.ts';
import { applyDefaultTick, dealColumns } from './deals.service.ts';
import { lastOrder } from './ranking.ts';
import { refreshTotals } from './lines.service.ts';
import { nextNumber } from './numbering.ts';
import { assertPayments, typedPayments } from './payments.ts';
import { payingPoints, payPointsFirst } from '#/modules/loyalty/scores/paying.ts';
import { restateDealVouchersQuietly } from '#/modules/loyalty/vouchers/dealRestate.ts';
import { prepareLines, type PreparedLine } from './prepare.ts';
import { todaysRates } from './rates.ts';
import { keepRates, type TakenRate } from './rates.service.ts';
import type { CreateDeal } from './schemas.ts';
import { conversationOf, linkConversation } from './conversation.ts';
import { recordStageEntry } from './stage-history.ts';

type CreateInput = z.infer<typeof CreateDeal>;

/**
 * Writes the deal, the rates it takes for its other currencies and its lines; the caller has
 * checked contacts and products and taken the rates with core. `id`: known before it is written,
 * when points it pays name it in core first.
 */
export const insertDeal = async (
  tx: Tx,
  member: PluginMember,
  { customerCode, ...input }: Omit<CreateInput, 'lines'>,
  lines: PreparedLine[],
  currency: string,
  rates: TakenRate[] = [],
  id = randomUUID(),
) => {
  const { stage, pipeline } = await stageFor(tx, member, input.stageId);

  assertStageAllows(member, stage.canEditMemberIds, 'edit deals in');
  await assertTeamRefs(tx, input, ...lines);

  const payments = typedPayments(pipeline.paymentTypes, {}, input.payments);

  assertPayments(
    pipeline.paymentTypes,
    null,
    {
      currency,
      customerId: input.customerId ?? null,
      companyId: input.companyId ?? null,
      payments,
      foreignPayments: input.foreignPayments,
    },
    customerCode,
  );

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
      id,
      payments,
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

  await recordStageEntry(tx, member, deal, null, stage);
  await keepRates(tx, member, deal.id, rates);

  if (lines.length) {
    await tx
      .insert(dealLines)
      .values(
        lines.map((line, order) => ({ ...line, order, orgId: member.orgId, dealId: deal.id })),
      );
    await refreshTotals(tx, deal.id);
  }

  await applyDefaultTick(tx, deal.id, stage);
  await publishCreated(tx, member, deal, stage);
  await publishAssignees(tx, member, deal, []);

  const [created] = await tx.select(dealColumns).from(deals).where(eq(deals.id, deal.id));

  if (!created) throw new ORPCError('INTERNAL_SERVER_ERROR');

  return created;
};

/**
 * Checks with core first, then writes in one transaction. Points it pays with stand in core
 * before it commits (`payPointsFirst`). Once it commits, pricing plans price its lines, its
 * customer's bonus vouchers give their free units on them, and its points follow (a job).
 */
export const createDeal = async (
  member: PluginMember,
  inOrg: <T>(fn: (tx: Tx, afterCommit: (work: FollowUp) => void) => Promise<T>) => Promise<T>,
  { lines, conversationProof, ...input }: CreateInput & { conversationProof?: string },
) => {
  const { pipeline, stage } = await withOrg(member.orgId, (tx) =>
    stageFor(tx, member, input.stageId),
  );

  const conversationId = conversationProof ? await conversationOf(member, conversationProof) : null;
  const currency = await orgCurrency(member.orgId);

  await assertContacts(member.orgId, input);

  // The field values by field id, as a save's are; a key that is no field's is refused.
  const checked = await core
    .forOrg(member.orgId)
    .dataValues.check({
      recordType: DEAL_FIELDS_TYPE,
      current: {},
      patch: fieldValues(input.properties),
      create: true,
      userId: member.userId,
    })
    .catch(passCoreError('fields'));

  const prepared = await prepareLines(
    member,
    { pipeline, branchId: input.branchIds[0], departmentId: input.departmentIds[0] },
    lines,
    currency,
  );

  const rates = await todaysRates(member.orgId, currency, [
    ...prepared.map((line) => line.currency),
    ...input.foreignPayments.map((payment) => payment.currency),
  ]);

  const target = { targetType: 'deal' as const, targetId: randomUUID() };

  return payingPoints(member.orgId, target, (guarded) =>
    inOrg(async (tx, afterCommit) => {
      const deal = await insertDeal(
        tx,
        member,
        { ...input, properties: checked.values },
        prepared,
        currency,
        rates,
        target.targetId,
      );

      if (conversationId) await linkConversation(tx, member.orgId, conversationId, deal.id);

      const productIds = prepared.flatMap((line) => (line.productId ? [line.productId] : []));

      if (productIds.length) afterCommit(() => useProducts(member.orgId, productIds));

      if (prepared.length) {
        afterCommit(async () => {
          await repriceDeal(member.orgId, deal.id);
          await restateDealVouchersQuietly(member.orgId, deal.id, member);
        });
      }

      await queueDealReceipt(tx, member, deal, afterCommit);
      await queueDealErkhet(tx, member, deal, afterCommit, 'created');
      await convertWhenWon(tx, member.orgId, deal.id, stage, afterCommit);
      await payPointsFirst(tx, member.orgId, target, guarded);

      return deal;
    }),
  );
};
