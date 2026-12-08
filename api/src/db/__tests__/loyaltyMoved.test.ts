import { afterAll, describe, expect, it } from 'vite-plus/test';
import { scratchDatabase } from '#/test/scratch-db.ts';

// Loyalty points moved to core's programmes: the migration that drops sales' ledger tables refuses
// to run while any of them holds a row, whichever organisation's, so no point is lost unseen.

const LEDGER_TABLES = [
  'sales_loyalty_wallets',
  'sales_loyalty_accounts',
  'sales_loyalty_balances',
  'sales_loyalty_entries',
  'sales_loyalty_lots',
  'sales_loyalty_tier_logs',
  'sales_loyalty_period_runs',
];

const dropped: (() => Promise<void>)[] = [];

afterAll(() => Promise.all(dropped.map((drop) => drop())));

/** A database migrated up to the ledger's last migration. */
const beforeTheMove = async () => {
  const db = await scratchDatabase();

  dropped.push(db.drop);
  await db.migrate('0030_ebarimt_taxpayer_bridge');

  return db;
};

// Each test makes a database and walks every migration up to the ledger's last, as startup does.
describe('the migration that drops the sales ledger', { timeout: 30_000 }, () => {
  it('drops the empty ledger tables, and campaigns name core’s programmes', async () => {
    const db = await beforeTheMove();

    await db.migrate('0031_loyalty_on_core');

    for (const table of LEDGER_TABLES) {
      await expect(db.query(`select 1 from ${table}`)).rejects.toThrow('does not exist');
    }

    // A campaign names a programme of core's: no foreign key holds it to sales' table anymore.
    await db.query(`
      set app.org_id = 'org-moved';
      insert into sales_loyalty_score_campaigns (id, org_id, title, program_id, created_by)
        values ('c1', 'org-moved', 'Points', 'core-program', 'member');
    `);
  });

  it('refuses while a ledger table holds a row of any organisation', async () => {
    const db = await beforeTheMove();

    // Row-level security hides this row from a query without its organisation in scope.
    await db.query(`
      set app.org_id = 'org-held';
      insert into sales_loyalty_wallets (id, org_id, name, owner_type, currency_ratio, point_value, created_by)
        values ('w1', 'org-held', 'Bonus', 'customer', 100, 100, 'member');
    `);

    await expect(db.migrate('0031_loyalty_on_core')).rejects.toThrow(
      'sales_loyalty_wallets still has rows: loyalty moved to core',
    );

    // Nothing was dropped.
    await db.query(`set app.org_id = 'org-held'; select 1 from sales_loyalty_wallets`);
  });

  it('refuses for a row deep in the ledger too', async () => {
    const db = await beforeTheMove();

    await db.query(`
      set app.org_id = 'org-held';
      insert into sales_loyalty_period_runs (id, org_id) values ('r1', 'org-held');
    `);

    await expect(db.migrate('0031_loyalty_on_core')).rejects.toThrow(
      'sales_loyalty_period_runs still has rows',
    );
  });
});
