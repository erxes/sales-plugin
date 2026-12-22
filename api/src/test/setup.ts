import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Client } from 'pg';
import { afterAll, vi } from 'vite-plus/test';
import type * as CoreModule from '#/core.ts';

// Tests never reach core: its catalog, customers and companies live in memory (fake-core.ts).
vi.mock('#/core.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof CoreModule>()),
  core: {
    ...(await import('./fake-core.ts')).fakeCore,
    fetchPlugin: vi.fn<typeof CoreModule.core.fetchPlugin>(
      async () => new Response(null, { status: 403 }),
    ),
  },
}));

// Runs before each test file: a throwaway database owned by a role without
// BYPASSRLS, like the plugin role core creates, migrated from drizzle/.
const adminUrl = process.env.DATA_TEST_URL;

if (!adminUrl) {
  throw new Error(
    'Set DATA_TEST_URL to a Postgres superuser, e.g. postgres://postgres:postgres@127.0.0.1:5432/postgres',
  );
}

const ROLE = 'sales_test';
const database = `sales_test_${randomBytes(4).toString('hex')}`;

// Core's tenant functions, which plugin migrations call, and stand-ins for its
// event and audit functions that record what the plugin sent (test/core.ts).
const CORE_FUNCTIONS = readFileSync(new URL('./core-functions.sql', import.meta.url), 'utf8');
const CORE_STAND_INS = readFileSync(new URL('./core-stand-ins.sql', import.meta.url), 'utf8');

const urlOf = (name: string, role?: string) => {
  const url = new URL(adminUrl);

  url.pathname = `/${name}`;

  if (role) {
    url.username = role;
    url.password = role;
  }

  return url.toString();
};

const run = async (url: string, statement: string) => {
  const client = new Client({ connectionString: url });

  await client.connect();

  try {
    await client.query(statement);
  } finally {
    await client.end();
  }
};

await run(
  adminUrl,
  `DO $$ BEGIN CREATE ROLE ${ROLE} LOGIN NOBYPASSRLS PASSWORD '${ROLE}';
   EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END $$`,
);

// Core's role for plugins' views (the manifest's `relations`), which migrations grant to.
await run(
  adminUrl,
  `DO $$ BEGIN CREATE ROLE erxes_core_reader NOLOGIN NOBYPASSRLS;
   EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END $$`,
);

await run(adminUrl, `CREATE DATABASE ${database} OWNER ${ROLE}`);

await run(urlOf(database), CORE_FUNCTIONS);

await run(
  urlOf(database),
  `${CORE_STAND_INS}
   GRANT SELECT ON test_core_events, test_core_audit, test_core_jobs TO ${ROLE};
   GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO ${ROLE};
   GRANT INSERT ON test_core_events, test_core_audit TO ${ROLE};`,
);

process.env.DATA_URL = urlOf(database, ROLE);

const { runMigrations } = await import('#/db/migrate.ts');

await runMigrations();

afterAll(async () => {
  const { pool } = await import('#/db/client.ts');

  await pool.end();
  await run(adminUrl, `DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
});
