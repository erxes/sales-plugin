// `pnpm db:migrate`: applies pending migrations without starting the API.
// Its own entry, because the API's bundle inlines migrate.ts into main.
import { pool } from './client.ts';
import { runMigrations } from './migrate.ts';

await runMigrations();
await pool.end();
