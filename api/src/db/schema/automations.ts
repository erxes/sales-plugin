import { jsonb, primaryKey, text } from 'drizzle-orm/pg-core';
import { createdAt, orgId } from '../columns.ts';
import { table } from '../table.ts';

/** What an automation action answered, by core's `Idempotency-Key`: a retry gets the same. */
export type ActionOutput = Record<string, string | number | boolean | null>;

/** Automation actions already run, by core's `Idempotency-Key`: a retry answers the same. */
export const actionRuns = table(
  'action_runs',
  {
    orgId: orgId(),
    key: text().notNull(),
    type: text().notNull(),
    output: jsonb().$type<ActionOutput>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ name: 'sales_action_runs_pkey', columns: [t.orgId, t.key] })],
);
