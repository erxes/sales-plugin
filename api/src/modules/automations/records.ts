import type { PluginMember } from '@erxes/plugin-sdk';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { RECORD_TYPES } from '#/automation-actions.ts';
import { permission } from '#/core.ts';
import { LOYALTY_RECORD_TYPES } from '#/loyalty-manifest.ts';
import { loyaltyRecords } from '#/modules/loyalty/records.ts';
import { boards, pipelines, stages } from '#/db/schema/pipelines.ts';
import { runInOrg } from '#/orpc.ts';
import { visiblePipelines, visibleStages } from '#/modules/pipelines/visibility.ts';

// The choices of an automation action's `plugin_record` inputs: core's builder asks
// `GET <api>/automations/records/<recordType>?parent=<value>` with the member's session.

type RecordType =
  | (typeof RECORD_TYPES)[keyof typeof RECORD_TYPES]
  | (typeof LOYALTY_RECORD_TYPES)[keyof typeof LOYALTY_RECORD_TYPES];

export const isRecordType = (type: string): type is RecordType =>
  [...Object.values<string>(RECORD_TYPES), ...Object.values<string>(LOYALTY_RECORD_TYPES)].includes(
    type,
  );

const isLoyaltyType = (
  type: RecordType,
): type is (typeof LOYALTY_RECORD_TYPES)[keyof typeof LOYALTY_RECORD_TYPES] =>
  Object.values<string>(LOYALTY_RECORD_TYPES).includes(type);

/** A stage the member can see, in a pipeline they can see, neither archived. */
const visibleStage = (member: PluginMember) => [
  isNull(stages.archivedAt),
  visiblePipelines(member),
  visibleStages(member),
];

/**
 * The pipelines the member can see, as "Board · Pipeline" in the boards' order; a
 * pipeline's stages (`parent`) in their order; or, with no `parent` (automation
 * conditions), every stage as "Pipeline · Stage". Archived ones are left out.
 */
const salesRecords = (
  member: PluginMember,
  type: (typeof RECORD_TYPES)[keyof typeof RECORD_TYPES],
  parent: string,
) =>
  member.can(permission('deal.view'))
    ? runInOrg(member.orgId, (tx) =>
        type === RECORD_TYPES.pipeline
          ? tx
              .select({
                value: pipelines.id,
                label: sql<string>`${boards.name} || ' · ' || ${pipelines.name}`,
              })
              .from(pipelines)
              .innerJoin(boards, eq(boards.id, pipelines.boardId))
              .where(
                and(
                  isNull(pipelines.archivedAt),
                  isNull(boards.archivedAt),
                  visiblePipelines(member),
                ),
              )
              .orderBy(asc(boards.order), asc(boards.createdAt), asc(pipelines.order))
          : parent
            ? tx
                .select({ value: stages.id, label: stages.name })
                .from(stages)
                .innerJoin(pipelines, eq(pipelines.id, stages.pipelineId))
                .where(and(eq(stages.pipelineId, parent), ...visibleStage(member)))
                .orderBy(asc(stages.order), asc(stages.createdAt))
            : tx
                .select({
                  value: stages.id,
                  label: sql<string>`${boards.name} || ' · ' || ${pipelines.name} || ' · ' || ${stages.name}`,
                })
                .from(stages)
                .innerJoin(pipelines, eq(pipelines.id, stages.pipelineId))
                .innerJoin(boards, eq(boards.id, pipelines.boardId))
                .where(
                  and(
                    isNull(pipelines.archivedAt),
                    isNull(boards.archivedAt),
                    ...visibleStage(member),
                  ),
                )
                .orderBy(
                  asc(boards.order),
                  asc(boards.createdAt),
                  asc(pipelines.order),
                  asc(stages.order),
                  asc(stages.createdAt),
                ),
      )
    : Promise.resolve([]);

export const automationRecords = (member: PluginMember, type: RecordType, parent = '') =>
  isLoyaltyType(type) ? loyaltyRecords(member, type, parent) : salesRecords(member, type, parent);
