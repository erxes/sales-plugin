// Copies the officenext organisation's sales data from old erxes 3 (Mongo) into this plugin's
// tables: boards, pipelines, stages, labels, deals and their lines and checklists (purchases
// and growth hacks become deals), teams, POS, eBarimt and Erkhet. migration/import-map.ts says
// where each old collection goes; the api/src/legacy/officenext converters say how.
//
//   MONGO_URL=mongodb://… DATA_URL=postgres://… ORG_ID=<core org id> \
//     pnpm migrate:import [--write] [--only erxes.deals] [--limit 100]
//
// Read-only on Mongo. Without --write it is a dry run: every insert runs in one transaction that
// is rolled back, and the report says what a real run would copy and skip, and why. Ids stay as
// they were and rows already there are skipped, so a second run copies nothing new. Run it after
// core's importer, whose `officenext_import.id_map` maps the users, customers, companies,
// products, units and fields it merged into other rows. The report goes to reports/sales-*.json.
import { parseArgs } from 'node:util';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { MongoClient } from 'mongodb';
import { Pool } from 'pg';
import { SOURCES } from '../migration/import-map.ts';
import {
  importStageConfigs,
  importRules,
  importSyncLogs,
  leaveOutConfig,
} from './officenext/accounting.ts';
import { importChecklistItems, importChecklists } from './officenext/checklists.ts';
import { importDeals } from './officenext/deals.ts';
import { importOrders, importPos, importPosParts } from './officenext/pos.ts';
import { Report } from './officenext/report.ts';
import { idsIn, leaveOut, loadIdMap, type Run } from './officenext/run.ts';
import {
  importBoards,
  importLabels,
  importPipelines,
  importStages,
  importTeams,
} from './officenext/structure.ts';

const { values: args } = parseArgs({
  options: {
    write: { type: 'boolean', default: false },
    only: { type: 'string' },
    limit: { type: 'string' },
  },
});

const { MONGO_URL, DATA_URL, ORG_ID } = process.env;

if (!MONGO_URL || !DATA_URL || !ORG_ID) {
  console.error('Set MONGO_URL, DATA_URL and ORG_ID.');
  process.exit(1);
}

const orgId = ORG_ID;

/** Thrown to roll a dry run back once everything ran. */
class DryRun extends Error {}

const steps: [string, (run: Run) => Promise<unknown>][] = [
  ['teams', importTeams],
  ['boards', importBoards],
  ['pipelines', importPipelines],
  ['stages', importStages],
  ['labels', importLabels],
  ['deals', importDeals],
  ['checklists', importChecklists],
  ['checklist items', importChecklistItems],
  ['POS', importPos],
  ['POS slots and groups', importPosParts],
  ['POS orders', importOrders],
  ['tax rules', importRules],
  ['stage configs', async (run) => importStageConfigs(run, await idsIn(run, 'sales_stages'))],
  ['Erkhet sync logs', importSyncLogs],
  [
    'left out',
    async (run) => {
      for (const { name, reason } of SOURCES) {
        if (!reason) continue;

        if (name.startsWith('erxes.configs.'))
          await leaveOutConfig(run, name.slice('erxes.configs.'.length), reason);
        else await leaveOut(run, name, reason);
      }
    },
  ],
];

const mongo = await MongoClient.connect(MONGO_URL, { readPreference: 'secondaryPreferred' });
const pool = new Pool({ connectionString: DATA_URL, application_name: 'sales-officenext-import' });
const db = drizzle({ client: pool, casing: 'snake_case' });
const report = new Report();
const started = Date.now();

try {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.org_id', ${orgId}, true)`);

    const organisation = await tx.execute<{ currency: string }>(
      sql`select currency from core_organizations where id = ${orgId}`,
    );

    const currency = organisation.rows[0]?.currency;

    if (!currency) throw new Error(`No organisation ${orgId} in this database.`);

    const idMap = await loadIdMap(tx);

    const run: Run = {
      tx,
      mongo,
      report,
      context: { orgId, currency, mapId: idMap.mapId },
      limit: args.limit === undefined ? undefined : Number(args.limit),
      only: args.only,
    };

    console.info(`Organisation ${orgId}, ${currency}; ${idMap.size} merged ids in the id map.`);

    for (const [name, step] of steps) {
      const time = Date.now();

      await step(run);
      console.info(`${name}: ${((Date.now() - time) / 1000).toFixed(1)} s`);
    }

    if (!args.write) throw new DryRun('dry run');
  });
} catch (error) {
  if (!(error instanceof DryRun)) throw error;
} finally {
  await mongo.close();
  await pool.end();
}

const path = report.save({
  written: args.write,
  orgId,
  only: args.only ?? null,
  limit: args.limit ?? null,
  seconds: Math.round((Date.now() - started) / 1000),
});

console.info(args.write ? 'Copied.' : 'Dry run: nothing changed. Run again with --write to copy.');

console.info(`Report: ${path}`);
