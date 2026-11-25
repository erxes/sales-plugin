import type { ORPCErrorConstructorMap } from '@orpc/server';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { type Tx, uniqueViolation } from '#/db/client.ts';
import { deals } from '#/db/schema/deals.ts';
import { LABEL_NAME_INDEX, labels } from '#/db/schema/pipelines.ts';
import { Label } from '#/modules/pipelines/schemas.ts';
import { reads, writes } from '#/orpc.ts';
import { pipelineFor } from '#/modules/pipelines/visibility.ts';
import { columnsOf, Color, found, Id, Name, Removed } from '#/modules/shared.ts';

const columns = columnsOf(labels);
const one = found('label');
const manage = permission('pipeline.manage');

const labelErrors = {
  LABEL_TAKEN: { status: 409, message: 'The pipeline has this label already' },
};

const taken =
  (errors: ORPCErrorConstructorMap<typeof labelErrors>) =>
  (error: unknown): never => {
    if (uniqueViolation(error) === LABEL_NAME_INDEX) throw errors.LABEL_TAKEN();

    throw error;
  };

const list = reads(permission('deal.view'))
  .route({ summary: "List a pipeline's deal labels by name" })
  .input(z.object({ pipelineId: Id }))
  .output(z.array(Label))
  .handler(async ({ input, context: { tx, member } }) => {
    await pipelineFor(tx, member, input.pipelineId);

    return tx
      .select(columns)
      .from(labels)
      .where(eq(labels.pipelineId, input.pipelineId))
      .orderBy(asc(labels.name));
  });

/** Deal editors may add labels to the pipelines they see, as the old card editor allowed. */
const create = writes(permission('deal.manage'), manage)
  .route({
    summary: 'Add a named, colored deal label to a pipeline; names are unique per pipeline',
  })
  .errors(labelErrors)
  .input(z.object({ pipelineId: Id, name: Name, color: Color }))
  .output(Label)
  .handler(async ({ input, context: { tx, member }, errors }) => {
    await pipelineFor(tx, member, input.pipelineId);

    return one(
      await tx
        .insert(labels)
        .values({ ...input, orgId: member.orgId, createdBy: member.userId })
        .returning(columns)
        .catch(taken(errors)),
    );
  });

const update = writes(manage)
  .route({ summary: "Change a label's name and color" })
  .errors(labelErrors)
  .input(z.object({ id: Id, name: Name, color: Color }))
  .output(Label)
  .handler(async ({ input: { id, ...fields }, context: { tx }, errors }) =>
    one(
      await tx
        .update(labels)
        .set(fields)
        .where(eq(labels.id, id))
        .returning(columns)
        .catch(taken(errors)),
    ),
  );

/** Deletes the label and takes it off every deal. */
const remove = writes(manage)
  .route({ summary: 'Delete a label for good and take it off every deal' })
  .input(z.object({ id: Id }))
  .output(Removed)
  .handler(async ({ input, context: { tx } }) => {
    const label = one(
      await tx.delete(labels).where(eq(labels.id, input.id)).returning({ id: labels.id }),
    );

    await tx
      .update(deals)
      .set({ labelIds: sql`array_remove(${deals.labelIds}, ${label.id})` })
      .where(sql`${label.id} = any(${deals.labelIds})`);

    return label;
  });

/** The ids among `labelIds` that belong to the pipeline; a deal keeps only those. */
export const labelsInPipeline = async (tx: Tx, pipelineId: string, labelIds: string[]) => {
  if (!labelIds.length) return [];

  const rows = await tx
    .select({ id: labels.id })
    .from(labels)
    .where(and(eq(labels.pipelineId, pipelineId), inArray(labels.id, labelIds)));

  return rows.map((row) => row.id);
};

export const labelProcedures = { list, create, update, remove };
