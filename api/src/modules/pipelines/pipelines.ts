import { and, asc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { audit } from '#/db/core-functions.ts';
import { boards, labels, pipelines, stages } from '#/db/schema/pipelines.ts';
import { callsCore, reads, writes } from '#/orpc.ts';
import { applyOrder, columnsOf, found, Id, Removed, Reorder, Reordered } from '#/modules/shared.ts';
import { walletPaymentRows } from '#/modules/loyalty/scores/pointPayments.ts';
import { walletsNamed } from '#/modules/loyalty/wallets.ts';
import { assertPaymentChoice } from '#/modules/payments/payments.service.ts';
import { PaymentChoice, SavedChoice } from '#/modules/payments/schemas.ts';
import { assertTeamRefs } from '#/modules/teams/teams.service.ts';
import { assertNoDeals, copyPipeline, saveStages, stagesOf } from './pipelines.service.ts';
import { Label, Pipeline, PipelineInput, Stage } from './schemas.ts';
import { pipelineFor, visiblePipelines } from './visibility.ts';

const columns = columnsOf(pipelines);
const one = found('pipeline');
const manage = permission('pipeline.manage');

const list = reads(permission('deal.view'))
  .route({ summary: "List a board's pipelines you can see, in order, active or archived" })
  .input(z.object({ boardId: Id, archived: z.boolean().default(false) }))
  .output(z.array(Pipeline))
  .handler(({ input, context: { tx, member } }) =>
    tx
      .select(columns)
      .from(pipelines)
      .where(
        and(
          eq(pipelines.boardId, input.boardId),
          input.archived ? isNotNull(pipelines.archivedAt) : isNull(pipelines.archivedAt),
          visiblePipelines(member),
        ),
      )
      .orderBy(asc(pipelines.order), asc(pipelines.createdAt)),
  );

/** A pipeline with its stages and labels. */
const get = reads(permission('deal.view'))
  .route({ summary: 'Get one pipeline with its stages in order and its labels' })
  .input(z.object({ id: Id }))
  .output(Pipeline.extend({ stages: z.array(Stage), labels: z.array(Label) }))
  .handler(async ({ input, context: { tx, member } }) => {
    const pipeline = await pipelineFor(tx, member, input.id);

    return {
      ...pipeline,
      stages: await stagesOf(tx, pipeline.id),
      labels: await tx
        .select(columnsOf(labels))
        .from(labels)
        .where(eq(labels.pipelineId, pipeline.id))
        .orderBy(asc(labels.name)),
    };
  });

/** Its payment types' wallets are core's: core is asked first, when it names one. */
const create = callsCore(manage)
  .route({
    summary: 'Create a pipeline on a board, placed last, with its stages in the order given',
  })
  .input(PipelineInput.extend({ boardId: Id }))
  .output(Pipeline)
  .handler(async ({ input: { stages: wanted, ...fields }, context: { member, inOrg } }) => {
    const wallets = await walletsNamed(
      member.orgId,
      fields.paymentTypes.map((row) => row.walletId),
    );

    // A deal pays with its customer's points.
    const paymentTypes = walletPaymentRows(wallets, fields.paymentTypes, ['customer']);

    return inOrg(async (tx) => {
      found('board')(
        await tx.select({ id: boards.id }).from(boards).where(eq(boards.id, fields.boardId)),
      );
      await assertTeamRefs(tx, fields, ...wanted);

      const [last] = await tx
        .select({ order: sql<number>`coalesce(max(${pipelines.order}), -1)` })
        .from(pipelines)
        .where(eq(pipelines.boardId, fields.boardId));

      const pipeline = one(
        await tx
          .insert(pipelines)
          .values({
            ...fields,
            paymentTypes,
            orgId: member.orgId,
            order: (last?.order ?? -1) + 1,
            createdBy: member.userId,
          })
          .returning(columns),
      );

      await saveStages(tx, member, pipeline.id, wanted);
      await audit(tx, member.userId, {
        action: 'pipeline.created',
        targetType: 'pipeline',
        targetId: pipeline.id,
        label: pipeline.name,
      });

      return pipeline;
    });
  });

/** Changes the pipeline and makes its stages match `stages`. */
const update = callsCore(manage)
  .route({
    summary: "Replace a pipeline's settings and stages; dropped stages must have no deals",
  })
  .input(PipelineInput.extend({ id: Id }))
  .output(Pipeline)
  .handler(async ({ input: { id, stages: wanted, ...fields }, context: { member, inOrg } }) => {
    const wallets = await walletsNamed(
      member.orgId,
      fields.paymentTypes.map((row) => row.walletId),
    );

    const paymentTypes = walletPaymentRows(wallets, fields.paymentTypes, ['customer']);

    return inOrg(async (tx) => {
      await assertTeamRefs(tx, fields, ...wanted);

      const pipeline = one(
        await tx
          .update(pipelines)
          .set({ ...fields, paymentTypes })
          .where(eq(pipelines.id, id))
          .returning(columns),
      );

      await saveStages(tx, member, pipeline.id, wanted);
      await audit(tx, member.userId, {
        action: 'pipeline.updated',
        targetType: 'pipeline',
        targetId: pipeline.id,
        label: pipeline.name,
      });

      return pipeline;
    });
  });

const reorder = writes(manage)
  .route({ summary: "Set the order of a board's pipelines from a list of their ids" })
  .input(Reorder)
  .output(Reordered)
  .handler(({ input, context: { tx } }) => applyOrder(tx, pipelines, input.ids));

/** Watchers hear when deals in the pipeline move. */
const watch = writes(permission('deal.view'))
  .route({ summary: 'Start or stop watching a pipeline, to hear when its deals move' })
  .input(z.object({ id: Id, watching: z.boolean() }))
  .output(Pipeline.pick({ id: true, watcherIds: true }))
  .handler(async ({ input, context: { tx, member } }) => {
    await pipelineFor(tx, member, input.id);

    const change = input.watching
      ? sql`array(select distinct unnest(array_append(${pipelines.watcherIds}, ${member.userId})))`
      : sql`array_remove(${pipelines.watcherIds}, ${member.userId})`;

    return one(
      await tx
        .update(pipelines)
        .set({ watcherIds: change })
        .where(eq(pipelines.id, input.id))
        .returning({ id: pipelines.id, watcherIds: pipelines.watcherIds }),
    );
  });

const setArchived = (archived: boolean) =>
  writes(manage)
    .route({ summary: archived ? 'Archive a pipeline' : 'Restore an archived pipeline' })
    .input(z.object({ id: Id }))
    .output(Pipeline)
    .handler(async ({ input, context: { tx, member } }) => {
      const pipeline = one(
        await tx
          .update(pipelines)
          .set({ archivedAt: archived ? new Date() : null })
          .where(eq(pipelines.id, input.id))
          .returning(columns),
      );

      await audit(tx, member.userId, {
        action: archived ? 'pipeline.archived' : 'pipeline.restored',
        targetType: 'pipeline',
        targetId: pipeline.id,
        label: pipeline.name,
      });

      return pipeline;
    });

/** Deletes a pipeline with its stages and labels; one with deals is archived instead. */
const remove = writes(manage)
  .route({
    summary: 'Delete a pipeline with its stages and labels for good; refused while it has deals',
  })
  .input(z.object({ id: Id }))
  .output(Removed)
  .handler(async ({ input, context: { tx, member } }) => {
    const ids = await tx
      .select({ id: stages.id })
      .from(stages)
      .where(eq(stages.pipelineId, input.id));

    await assertNoDeals(
      tx,
      ids.map((stage) => stage.id),
      'pipeline',
    );

    const pipeline = one(
      await tx
        .delete(pipelines)
        .where(eq(pipelines.id, input.id))
        .returning({ id: pipelines.id, name: pipelines.name }),
    );

    await audit(tx, member.userId, {
      action: 'pipeline.removed',
      targetType: 'pipeline',
      targetId: pipeline.id,
      label: pipeline.name,
    });

    return { id: pipeline.id };
  });

const copy = writes(manage)
  .route({ summary: 'Copy a pipeline with its stages and labels to a board, without its deals' })
  .input(z.object({ id: Id, boardId: Id }))
  .output(Pipeline)
  .handler(async ({ input, context: { tx, member } }) => {
    const source = await pipelineFor(tx, member, input.id);

    found('board')(
      await tx.select({ id: boards.id }).from(boards).where(eq(boards.id, input.boardId)),
    );

    return copyPipeline(tx, member, source, input.boardId);
  });

/**
 * The gateways the pipeline's online invoices go through, first offered first, and the eBarimt
 * config its deals' receipts come from; checked against core's, then saved at once.
 */
const setPayments = callsCore(manage)
  .route({
    summary: "Set a pipeline's payment gateways in order and its eBarimt config, checked with core",
  })
  .input(PaymentChoice)
  .output(SavedChoice)
  .handler(async ({ input: { id, gatewayIds, ebarimtId }, context: { member, inOrg } }) => {
    await assertPaymentChoice(member.orgId, { gatewayIds, ebarimtId });

    return inOrg(async (tx) => {
      const { name, ...saved } = one(
        await tx
          .update(pipelines)
          .set({ paymentGatewayIds: gatewayIds, ebarimtId })
          .where(eq(pipelines.id, id))
          .returning({
            id: pipelines.id,
            name: pipelines.name,
            paymentGatewayIds: pipelines.paymentGatewayIds,
            ebarimtId: pipelines.ebarimtId,
          }),
      );

      await audit(tx, member.userId, {
        action: 'pipeline.payments_changed',
        targetType: 'pipeline',
        targetId: id,
        label: name,
        changes: { gatewayIds, ebarimtId },
      });

      return saved;
    });
  });

export const pipelineProcedures = {
  list,
  get,
  create,
  update,
  reorder,
  watch,
  archive: setArchived(true),
  restore: setArchived(false),
  remove,
  copy,
  setPayments,
};
