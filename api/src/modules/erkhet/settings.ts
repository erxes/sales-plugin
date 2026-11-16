import { ORPCError } from '@orpc/server';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { audit } from '#/db/core-functions.ts';
import { erkhetPosConfigs, erkhetSettings, erkhetStageConfigs } from '#/db/schema/erkhet.ts';
import { stages } from '#/db/schema/pipelines.ts';
import { pos } from '#/db/schema/pos.ts';
import { reads, writes } from '#/orpc.ts';
import { columnsOf, found, Id, notFound, Removed } from '#/modules/shared.ts';
import { assertTeams } from '#/modules/teams/teams.service.ts';
import {
  PosConfig,
  PosConfigRow,
  Settings,
  SettingsRow,
  StageConfig,
  StageConfigRow,
} from './schemas.ts';

const view = permission('erkhet.view');
const manage = permission('erkhet.manage');

const {
  apiSecret: _apiSecret,
  apiToken: _apiToken,
  ...settingsColumns
} = columnsOf(erkhetSettings);

const stageColumns = columnsOf(erkhetStageConfigs);
const posColumns = columnsOf(erkhetPosConfigs);

const withSecret = <T>(row: T) => ({ ...row, hasSecret: true });

/** The organisation's Erkhet connection; null until saved, and nothing goes to Erkhet till then. */
const get = reads(view)
  .output(SettingsRow.nullable())
  .handler(async ({ context: { tx } }) => {
    const [row] = await tx.select(settingsColumns).from(erkhetSettings);

    return row ? withSecret(row) : null;
  });

const save = writes(manage)
  .input(Settings)
  .output(SettingsRow)
  .handler(async ({ input, context: { tx, member } }) => {
    const { apiSecret, apiToken, ...fields } = input;
    const [saved] = await tx.select({ orgId: erkhetSettings.orgId }).from(erkhetSettings);

    if (!saved && (!apiSecret || !apiToken)) {
      throw new ORPCError('BAD_REQUEST', { message: 'Enter the API secret and token' });
    }

    const secrets = { ...(apiSecret && { apiSecret }), ...(apiToken && { apiToken }) };

    const row = found('settings')(
      await tx
        .insert(erkhetSettings)
        .values({
          ...fields,
          apiSecret: apiSecret ?? '',
          apiToken: apiToken ?? '',
          orgId: member.orgId,
          updatedBy: member.userId,
        })
        .onConflictDoUpdate({
          target: erkhetSettings.orgId,
          set: { ...fields, ...secrets, updatedBy: member.userId },
        })
        .returning(settingsColumns),
    );

    await audit(tx, member.userId, {
      action: 'erkhet.settings.saved',
      targetType: 'erkhet_settings',
      targetId: member.orgId,
      label: 'Erkhet settings',
      changes: {
        enabled: input.enabled,
        url: input.url,
        secretChanged: Boolean(apiSecret),
        tokenChanged: Boolean(apiToken),
      },
    });

    return withSecret(row);
  });

/** The stages that send deals to Erkhet, with where they sit. */
const stageConfigs = reads(view)
  .output(z.array(StageConfigRow.extend({ stageName: z.string(), pipelineId: z.string() })))
  .handler(({ context: { tx } }) =>
    tx
      .select({ ...stageColumns, stageName: stages.name, pipelineId: stages.pipelineId })
      .from(erkhetStageConfigs)
      .innerJoin(stages, eq(stages.id, erkhetStageConfigs.stageId))
      .orderBy(asc(erkhetStageConfigs.createdAt)),
  );

/** Sets what entering the stage sends to Erkhet; one setting per stage. */
const saveStageConfig = writes(manage)
  .input(StageConfig)
  .output(StageConfigRow)
  .handler(async ({ input, context: { tx, member } }) => {
    const [stage] = await tx
      .select({ id: stages.id })
      .from(stages)
      .where(eq(stages.id, input.stageId));

    if (!stage) throw notFound('stage');

    await assertTeams(
      tx,
      'branch',
      input.moveRules.flatMap((rule) => (rule.branchId ? [rule.branchId] : [])),
    );
    await assertTeams(
      tx,
      'department',
      input.moveRules.flatMap((rule) => (rule.departmentId ? [rule.departmentId] : [])),
    );

    const { stageId: _stageId, ...fields } = input;

    const row = found('stage setting')(
      await tx
        .insert(erkhetStageConfigs)
        .values({ ...input, orgId: member.orgId, createdBy: member.userId })
        .onConflictDoUpdate({
          target: [erkhetStageConfigs.orgId, erkhetStageConfigs.stageId],
          set: fields,
        })
        .returning(stageColumns),
    );

    await audit(tx, member.userId, {
      action: 'erkhet.stage_config.saved',
      targetType: 'erkhet_stage_config',
      targetId: row.id,
      label: row.title,
      changes: { stageId: row.stageId, kind: row.kind },
    });

    return row;
  });

const removeStageConfig = writes(manage)
  .input(z.object({ id: Id }))
  .output(Removed)
  .handler(async ({ input, context: { tx, member } }) => {
    const removed = found('stage setting')(
      await tx
        .delete(erkhetStageConfigs)
        .where(eq(erkhetStageConfigs.id, input.id))
        .returning({ id: erkhetStageConfigs.id, title: erkhetStageConfigs.title }),
    );

    await audit(tx, member.userId, {
      action: 'erkhet.stage_config.removed',
      targetType: 'erkhet_stage_config',
      targetId: removed.id,
      label: removed.title,
    });

    return { id: removed.id };
  });

/** The POS whose orders go to Erkhet, with their names. */
const posConfigs = reads(view)
  .output(z.array(PosConfigRow.extend({ posName: z.string() })))
  .handler(({ context: { tx } }) =>
    tx
      .select({ ...posColumns, posName: pos.name })
      .from(erkhetPosConfigs)
      .innerJoin(pos, eq(pos.id, erkhetPosConfigs.posId))
      .orderBy(asc(erkhetPosConfigs.createdAt)),
  );

/** Sets how the POS's paid and returned orders go to Erkhet; one setting per POS. */
const savePosConfig = writes(manage)
  .input(PosConfig)
  .output(PosConfigRow)
  .handler(async ({ input, context: { tx, member } }) => {
    const [found_] = await tx
      .select({ id: pos.id, name: pos.name })
      .from(pos)
      .where(eq(pos.id, input.posId));

    if (!found_) throw notFound('POS');

    const { posId: _posId, ...fields } = input;

    const row = found('POS setting')(
      await tx
        .insert(erkhetPosConfigs)
        .values({ ...input, orgId: member.orgId, createdBy: member.userId })
        .onConflictDoUpdate({
          target: [erkhetPosConfigs.orgId, erkhetPosConfigs.posId],
          set: fields,
        })
        .returning(posColumns),
    );

    await audit(tx, member.userId, {
      action: 'erkhet.pos_config.saved',
      targetType: 'erkhet_pos_config',
      targetId: row.id,
      label: found_.name,
      changes: { posId: row.posId, enabled: row.enabled },
    });

    return row;
  });

const removePosConfig = writes(manage)
  .input(z.object({ id: Id }))
  .output(Removed)
  .handler(async ({ input, context: { tx, member } }) => {
    const removed = found('POS setting')(
      await tx
        .delete(erkhetPosConfigs)
        .where(eq(erkhetPosConfigs.id, input.id))
        .returning({ id: erkhetPosConfigs.id, posId: erkhetPosConfigs.posId }),
    );

    await audit(tx, member.userId, {
      action: 'erkhet.pos_config.removed',
      targetType: 'erkhet_pos_config',
      targetId: removed.id,
      label: removed.posId,
    });

    return { id: removed.id };
  });

export const erkhetSettingsProcedures = {
  settings: get,
  saveSettings: save,
  stageConfigs,
  saveStageConfig,
  removeStageConfig,
  posConfigs,
  savePosConfig,
  removePosConfig,
};
