import { ebarimtProductRules, ebarimtStageConfigs } from '../../api/src/db/schema/ebarimt.ts';
import {
  erkhetSettings,
  erkhetStageConfigs,
  erkhetSyncLogs,
} from '../../api/src/db/schema/erkhet.ts';
import {
  convertEbarimtStage,
  convertErkhetSettings,
  convertErkhetStage,
  convertRule,
  convertSyncLog,
} from '../../api/src/legacy/officenext/accounting.ts';
import { type Converted, Json } from '../../api/src/legacy/officenext/common.ts';
import { documents, idOf, leaveOut, readAll, type Run } from './run.ts';
import { type Pending, writeRows } from './writer.ts';

/** eBarimt and Erkhet: tax rules, stage configs and the Erkhet connection (old `configs`), and the sync history. */

/** An old config's value by its code (`stageInEbarimt`), its stage entries keyed by stage id. */
const config = async (run: Run, code: string) => {
  const [found] = await readAll(run, 'erxes.configs', { code });

  return found ? found.value : undefined;
};

/** A stage config's entries (`{ [stageId]: settings }`), converted, each kept when its stage landed. */
const stageEntries = async <R extends { id?: string; stageId: string }>(
  run: Run,
  code: string,
  stageIds: Set<string>,
  convert: (stageId: string, value: unknown) => Converted<R>,
) => {
  const source = `erxes.configs.${code}`;
  const entries = Object.entries(Json.parse(await config(run, code)) ?? {});
  const items: Pending<R>[] = [];

  run.report.seen(source, entries.length);

  for (const [stageId, value] of entries) {
    const converted = convert(stageId, value);

    if ('skip' in converted) run.report.skip(source, stageId, converted.skip);
    else if (!stageIds.has(converted.row.stageId))
      run.report.skip(source, stageId, 'stage not imported');
    else items.push({ ...converted, source, id: stageId, key: converted.row.id ?? stageId });
  }

  return items;
};

export const importStageConfigs = async (run: Run, stageIds: Set<string>) => {
  const { context } = run;

  const ebarimt = [
    ...(await stageEntries(run, 'stageInEbarimt', stageIds, (stageId, value) =>
      convertEbarimtStage(stageId, value, 'put', context),
    )),
    ...(await stageEntries(run, 'returnStageInEbarimt', stageIds, (stageId, value) =>
      convertEbarimtStage(stageId, value, 'return', context),
    )),
  ];

  const erkhet = [
    ...(await stageEntries(run, 'ebarimtConfig', stageIds, (stageId, value) =>
      convertErkhetStage(stageId, value, 'sale', context),
    )),
    ...(await stageEntries(run, 'stageInMoveConfig', stageIds, (stageId, value) =>
      convertErkhetStage(stageId, value, 'move', context),
    )),
    ...(await stageEntries(run, 'returnEbarimtConfig', stageIds, (stageId, value) =>
      convertErkhetStage(stageId, value, 'return', context),
    )),
  ];

  await writeRows(run.tx, run.report, ebarimtStageConfigs, ebarimtStageConfigs.id, ebarimt);
  await writeRows(run.tx, run.report, erkhetStageConfigs, erkhetStageConfigs.id, erkhet);

  // The Erkhet connection records documents as the sale stage's user.
  const userEmail = erkhet.map((item) => item.row.userEmail).find(Boolean) ?? null;
  const settings = await config(run, 'ERKHET');

  if (settings !== undefined) {
    const source = 'erxes.configs.ERKHET';
    const converted = convertErkhetSettings(settings, userEmail, context);

    run.report.seen(source);

    if ('skip' in converted) run.report.skip(source, 'ERKHET', converted.skip);
    else
      await writeRows(run.tx, run.report, erkhetSettings, erkhetSettings.orgId, [
        { ...converted, source, id: 'ERKHET', key: context.orgId },
      ]);
  }
};

/** A config with no place, counted so the report shows it. */
export const leaveOutConfig = async (run: Run, code: string, reason: string) => {
  if ((await config(run, code)) === undefined) return;

  run.report.seen(`erxes.configs.${code}`);
  run.report.skip(`erxes.configs.${code}`, code, reason);
};

export const importRules = async (run: Run) => {
  const items: Pending<typeof ebarimtProductRules.$inferInsert>[] = [];

  for await (const document of documents(run, 'erxes.ebarimt_product_rules')) {
    run.report.seen('erxes.ebarimt_product_rules');

    const converted = convertRule(document, run.context);

    if ('skip' in converted)
      run.report.skip('erxes.ebarimt_product_rules', idOf(document), converted.skip);
    else
      items.push({
        ...converted,
        source: 'erxes.ebarimt_product_rules',
        id: idOf(document),
        key: idOf(document),
      });
  }

  await writeRows(run.tx, run.report, ebarimtProductRules, ebarimtProductRules.id, items);

  // Product groups (a main product sold with a sub product) had no rows to copy.
  await leaveOut(
    run,
    'erxes.ebarimt_product_groups',
    'had no rows when the importer was written: copy them by hand',
  );
};

export const importSyncLogs = async (run: Run) => {
  const items: Pending<typeof erkhetSyncLogs.$inferInsert>[] = [];
  const source = 'erxes.syncerkhet_synclogs';

  for await (const document of documents(run, source)) {
    run.report.seen(source);

    const converted = convertSyncLog(document, run.context);

    if ('skip' in converted) run.report.skip(source, idOf(document), converted.skip);
    else items.push({ ...converted, source, id: idOf(document), key: idOf(document) });
  }

  await writeRows(run.tx, run.report, erkhetSyncLogs, erkhetSyncLogs.id, items);
};
