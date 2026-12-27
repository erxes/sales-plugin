import { DrizzleQueryError, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { DatabaseError, Pool } from 'pg';
import { config, PLUGIN } from '#/config.ts';
import { logger } from '#/logger.ts';

/**
 * pg's 10 connections. A request that waits 10 s for one fails instead of queueing for good, so a
 * saturated pool fails requests and the plugin goes on once connections come back.
 */
export const pool = new Pool({
  connectionString: config.dataUrl,
  application_name: PLUGIN,
  connectionTimeoutMillis: 10_000,
});

// A connection that breaks (Postgres restarted, a failover, a timeout) is dropped and replaced, and
// the query or transaction on it fails. Without a listener, its error would end the process. The
// pool listens only while a connection is idle, so each connection gets a listener of its own.
pool.on('connect', (client) => {
  client.on('error', (error) => {
    logger.error({ err: error }, 'database connection failed');
  });
});

// The pool repeats an idle connection's error, which the connection's own listener has logged.
pool.on('error', () => undefined);

export const db = drizzle({ client: pool, casing: 'snake_case' });

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The unique index a failed write hit (Postgres 23505), or undefined for any other error. */
export const uniqueViolation = (error: unknown) => {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;

  return cause instanceof DatabaseError && cause.code === '23505' ? cause.constraint : undefined;
};

/**
 * Runs `fn` in a transaction scoped to one organisation. Row-level security
 * shows and accepts only that organisation's rows, so queries carry no org
 * filter, and every query that touches a table goes through here.
 */
export const withOrg = <T>(orgId: string, fn: (tx: Tx) => Promise<T>) =>
  db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.org_id', ${orgId}, true)`);

    return fn(tx);
  });
