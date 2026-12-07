import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { Client } from 'pg';
import { z } from 'zod';

// A database of its own for a test that walks the migrations one at a time, owned by the test
// role as `setup.ts` makes them, with core's tenant functions.

const ROLE = 'sales_test';

const folder = resolve(import.meta.dirname, '../../drizzle');

const Journal = z.object({ entries: z.array(z.object({ tag: z.string() })) });

const urlOf = (name: string, role?: string) => {
  const url = new URL(process.env.DATA_TEST_URL ?? '');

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

/** Each migration's tag and SQL, in the order they apply. */
const migrations = () => {
  const { entries } = Journal.parse(
    JSON.parse(readFileSync(join(folder, 'meta', '_journal.json'), 'utf8')),
  );

  return readMigrationFiles({ migrationsFolder: folder }).map((migration, index) => ({
    tag: entries[index]?.tag ?? '',
    sql: migration.sql.join('\n;\n'),
  }));
};

/**
 * A fresh database: `migrate(tag)` applies the migrations after the last applied up to `tag`,
 * `query(statement)` runs as the plugin's role, `drop()` removes it.
 */
export const scratchDatabase = async () => {
  const name = `sales_scratch_${randomBytes(4).toString('hex')}`;
  const url = urlOf(name, ROLE);
  const all = migrations();
  let applied = 0;

  await run(urlOf('postgres'), `CREATE DATABASE ${name} OWNER ${ROLE}`);
  await run(urlOf(name), readFileSync(new URL('./core-functions.sql', import.meta.url), 'utf8'));

  return {
    query: (statement: string) => run(url, statement),
    migrate: async (tag: string) => {
      const until = all.findIndex((migration) => migration.tag === tag);

      if (until < 0) throw new Error(`no migration ${tag}`);

      const pending = all.slice(applied, until + 1);

      applied = until + 1;
      await run(url, pending.map((migration) => migration.sql).join('\n;\n'));
    },
    drop: () => run(urlOf('postgres'), `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`),
  };
};
