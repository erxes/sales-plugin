import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';

// A hub that ran main's migrations, which kept a line's pricing plans in plan_discount and
// plan_names, upgraded to the ones that keep them in `discounts`. Its own database file.

const MIGRATIONS = resolve(import.meta.dirname, '../../drizzle');
const dir = mkdtempSync(join(tmpdir(), 'hub-upgrade-'));
const client = createClient({ url: `file:${join(dir, 'hub.db')}` });
const db = drizzle({ client });

const Journal = z.looseObject({ entries: z.array(z.looseObject({ tag: z.string() })) });

const Parts = z.array(
  z.object({ kind: z.string(), percent: z.number(), title: z.string().nullable() }),
);

/** A line's `discounts` as the database gives it: JSON text. */
const Line = z.object({ discounts: z.string().transform((text) => Parts.parse(JSON.parse(text))) });

/** The migrations as they were up to `tag`. */
const migrationsUpTo = (tag: string) => {
  const folder = join(dir, 'drizzle');

  cpSync(MIGRATIONS, folder, { recursive: true });

  const path = join(folder, 'meta', '_journal.json');
  const journal = Journal.parse(JSON.parse(readFileSync(path, 'utf8')));
  const last = journal.entries.findIndex((entry) => entry.tag === tag);

  writeFileSync(path, JSON.stringify({ ...journal, entries: journal.entries.slice(0, last + 1) }));

  return folder;
};

afterAll(() => {
  client.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('upgrading a hub from main’s migrations', () => {
  it('keeps what made up each line’s discount: the plans by name, then the cashier', async () => {
    await migrate(db, { migrationsFolder: migrationsUpTo('0005_pricing_plans') });

    await client.batch([
      `INSERT INTO poses (id, name, token, config, pulled_at) VALUES ('pos-1', 'Till', 'pos_x', '{}', 0)`,
      `INSERT INTO orders (id, pos_id, number, created_at, updated_at)
        VALUES ('o1', 'pos-1', '20261123_0001', 0, 0)`,
      // Lattes: 10% by a plan, then the cashier's 10% of what it left. A tea a plan gave free. A
      // tea with the cashier's 10% only. The service charge, with no discount.
      `INSERT INTO order_items (id, order_id, product_id, name, quantity, unit_price, discount_percent,
        discount, plan_discount, plan_names, is_bonus, is_package, position, created_at) VALUES
        ('i1', 'o1', 'p1', 'Latte', 2, 850000, 19, 323000, 170000, '["Happy hour"]', 0, 0, 0, 0),
        ('i2', 'o1', 'p2', 'Tea', 1, 400000, 100, 400000, 400000, '["Tea on us"]', 1, 0, 1, 0),
        ('i3', 'o1', 'p2', 'Tea', 1, 400000, 10, 40000, 0, '[]', 0, 0, 2, 0),
        ('i4', 'o1', 'p3', 'Service', 1, 85000, 0, 0, 0, '[]', 0, 1, 3, 0)`,
    ]);

    await migrate(db, { migrationsFolder: MIGRATIONS });

    const { rows } = await client.execute('SELECT discounts FROM order_items ORDER BY position');

    expect(rows.map((row) => Line.parse(row).discounts)).toEqual([
      [
        { kind: 'pricing', percent: 10, title: 'Happy hour' },
        { kind: 'direct', percent: 9, title: null },
      ],
      [{ kind: 'pricing', percent: 100, title: 'Tea on us' }],
      [{ kind: 'direct', percent: 10, title: null }],
      [],
    ]);
  });
});
