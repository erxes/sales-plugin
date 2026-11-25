import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { stagePlaces } from '#/db/schema/places.ts';
import { stages } from '#/db/schema/pipelines.ts';
import { reads, writes } from '#/orpc.ts';
import { dealFor } from '#/modules/deals/deals.service.ts';
import { columnsOf, found, Id, notFound, Removed } from '#/modules/shared.ts';
import { assertTeams } from '#/modules/teams/teams.service.ts';
import { Slip, StagePlacesInput, StagePlacesRow } from './schemas.ts';
import { slipsFor } from './slips.ts';

const manage = permission('pipeline.manage');
const columns = columnsOf(stagePlaces);

/** Every stage's product places, with where the stage sits, for deals and their setup. */
const list = reads(permission('deal.view'), manage)
  .route({
    summary: "List every stage's product place and print settings, with its name and pipeline",
  })
  .output(z.array(StagePlacesRow.extend({ stageName: z.string(), pipelineId: z.string() })))
  .handler(({ context: { tx } }) =>
    tx
      .select({ ...columns, stageName: stages.name, pipelineId: stages.pipelineId })
      .from(stagePlaces)
      .innerJoin(stages, eq(stages.id, stagePlaces.stageId))
      .orderBy(asc(stagePlaces.createdAt)),
  );

/** Sets what entering the stage does to a deal's lines; one setting per stage. */
const save = writes(manage)
  .route({
    summary: "Set where a stage sends a deal's lines (branch, department) and the slips it prints",
  })
  .input(StagePlacesInput)
  .output(StagePlacesRow)
  .handler(async ({ input, context: { tx, member } }) => {
    const [stage] = await tx
      .select({ id: stages.id })
      .from(stages)
      .where(eq(stages.id, input.stageId));

    if (!stage) throw notFound('stage');

    const groups = [...input.places, ...(input.print?.groups ?? [])];

    await assertTeams(
      tx,
      'branch',
      groups.flatMap((group) => (group.branchId ? [group.branchId] : [])),
    );
    await assertTeams(
      tx,
      'department',
      groups.flatMap((group) => (group.departmentId ? [group.departmentId] : [])),
    );

    const { stageId: _stageId, ...fields } = input;

    return found('stage setting')(
      await tx
        .insert(stagePlaces)
        .values({ ...input, orgId: member.orgId, createdBy: member.userId })
        .onConflictDoUpdate({ target: [stagePlaces.orgId, stagePlaces.stageId], set: fields })
        .returning(columns),
    );
  });

const remove = writes(manage)
  .route({ summary: "Delete a stage's product place and print settings" })
  .input(z.object({ id: Id }))
  .output(Removed)
  .handler(async ({ input, context: { tx } }) =>
    found('stage setting')(
      await tx
        .delete(stagePlaces)
        .where(eq(stagePlaces.id, input.id))
        .returning({ id: stagePlaces.id }),
    ),
  );

/** The slips the deal prints in its stage: none when the stage prints nothing. */
const slips = reads(permission('deal.view'))
  .route({
    summary: 'Get the slips a deal prints per branch and department; amounts in smallest unit',
  })
  .input(z.object({ dealId: Id }))
  .output(z.array(Slip))
  .handler(async ({ input, context: { tx, member } }) => {
    const { deal } = await dealFor(tx, member, input.dealId);

    const [config] = await tx
      .select({ print: stagePlaces.print })
      .from(stagePlaces)
      .where(eq(stagePlaces.stageId, deal.stageId));

    return config?.print ? slipsFor(tx, deal, config.print) : [];
  });

export const placeProcedures = { list, save, remove, slips };
