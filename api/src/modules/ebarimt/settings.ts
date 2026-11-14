import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { audit } from '#/db/core-functions.ts';
import { ebarimtSettings, ebarimtStageConfigs } from '#/db/schema/ebarimt.ts';
import { stages } from '#/db/schema/pipelines.ts';
import { reads, writes } from '#/orpc.ts';
import { columnsOf, found, Id, notFound, Removed } from '#/modules/shared.ts';
import { Settings, SettingsRow, StageConfig, StageConfigRow } from './schemas.ts';

const view = permission('ebarimt.view');
const manage = permission('ebarimt.manage');
const settingsColumns = columnsOf(ebarimtSettings);
const stageColumns = columnsOf(ebarimtStageConfigs);

/** The organisation's eBarimt settings; null until saved, and eBarimt is off till then. */
const get = reads(view)
  .output(SettingsRow.nullable())
  .handler(async ({ context: { tx } }) => {
    const [row] = await tx.select(settingsColumns).from(ebarimtSettings);

    return row ?? null;
  });

const save = writes(manage)
  .input(Settings)
  .output(SettingsRow)
  .handler(async ({ input, context: { tx, member } }) => {
    const row = found('settings')(
      await tx
        .insert(ebarimtSettings)
        .values({ ...input, orgId: member.orgId, updatedBy: member.userId })
        .onConflictDoUpdate({
          target: ebarimtSettings.orgId,
          set: { ...input, updatedBy: member.userId },
        })
        .returning(settingsColumns),
    );

    await audit(tx, member.userId, {
      action: 'ebarimt.settings.saved',
      targetType: 'ebarimt_settings',
      targetId: member.orgId,
      label: 'eBarimt settings',
      changes: { enabled: input.enabled, posApiUrl: input.posApiUrl },
    });

    return row;
  });

/** The stages that issue or return receipts, with where they sit. */
const stageConfigs = reads(view)
  .output(z.array(StageConfigRow.extend({ stageName: z.string(), pipelineId: z.string() })))
  .handler(({ context: { tx } }) =>
    tx
      .select({ ...stageColumns, stageName: stages.name, pipelineId: stages.pipelineId })
      .from(ebarimtStageConfigs)
      .innerJoin(stages, eq(stages.id, ebarimtStageConfigs.stageId))
      .orderBy(asc(ebarimtStageConfigs.createdAt)),
  );

/** Sets what entering the stage does; one setting per stage. */
const saveStageConfig = writes(manage)
  .input(StageConfig)
  .output(StageConfigRow)
  .handler(async ({ input, context: { tx, member } }) => {
    const [stage] = await tx
      .select({ id: stages.id })
      .from(stages)
      .where(eq(stages.id, input.stageId));

    if (!stage) throw notFound('stage');

    return found('stage setting')(
      await tx
        .insert(ebarimtStageConfigs)
        .values({ ...input, orgId: member.orgId, createdBy: member.userId })
        .onConflictDoUpdate({
          target: [ebarimtStageConfigs.orgId, ebarimtStageConfigs.stageId],
          set: { kind: input.kind, title: input.title, overrides: input.overrides },
        })
        .returning(stageColumns),
    );
  });

const removeStageConfig = writes(manage)
  .input(z.object({ id: Id }))
  .output(Removed)
  .handler(async ({ input, context: { tx } }) =>
    found('stage setting')(
      await tx
        .delete(ebarimtStageConfigs)
        .where(eq(ebarimtStageConfigs.id, input.id))
        .returning({ id: ebarimtStageConfigs.id }),
    ),
  );

export const settingsProcedures = {
  settings: get,
  saveSettings: save,
  stageConfigs,
  saveStageConfig,
  removeStageConfig,
};
