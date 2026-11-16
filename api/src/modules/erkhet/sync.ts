import { enqueueJob } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, eq, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ERKHET_JOB } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { deals } from '#/db/schema/deals.ts';
import { type ERKHET_CONTENT_TYPES, erkhetSyncLogs } from '#/db/schema/erkhet.ts';
import { logger } from '#/logger.ts';
import { credentialsOf, enabledSettings } from './config.ts';
import {
  dealDocument,
  type Document,
  NotSendable,
  posOrderDocument,
  type Request,
} from './documents.ts';
import { authOf, messageBody, sendMessage } from './erkhet-api.ts';

// Every document Erkhet gets is a sync log, made in the transaction of the
// change that asks for it (a deal entering a stage, a POS order paid, a core
// product changing). Right after the change commits the plugin sends it; the
// same transaction queues a core job a minute out, which sends it again if
// Erkhet could not be reached. Erkhet refusing is kept on the log: a member
// fixes the deal and sends it again from the sync history.

export type SyncLog = typeof erkhetSyncLogs.$inferSelect;

export interface SyncEntry {
  key: string;
  contentType: (typeof ERKHET_CONTENT_TYPES)[number];
  contentId: string;
  action: string;
  stageId?: string | null;
  createdBy?: string | null;
  /** Catalog changes carry their document; deals and POS orders build theirs when sent. */
  request?: Request;
}

const RETRY_AFTER_MS = 60_000;

/** A log being sent for this long was interrupted, and may be taken again. */
const STUCK = sql`now() - interval '2 minutes'`;

const OrgRow = z.object({ orgId: z.string() });

/**
 * Makes the log, once per `key`, and queues its retry job. Returns the log's
 * id, or null when the key was taken. Call it in the change's transaction.
 */
export const queueSync = async (tx: Tx, entry: SyncEntry) => {
  const { rows } = await tx.execute(sql`select current_setting('app.org_id') as "orgId"`);
  const { orgId } = OrgRow.parse(rows[0]);

  const [log] = await tx
    .insert(erkhetSyncLogs)
    .values({ ...entry, orgId })
    .onConflictDoNothing()
    .returning({ id: erkhetSyncLogs.id });

  if (!log) return null;

  // A savepoint keeps the change when queueing fails; the direct attempt still runs.
  try {
    await tx.transaction((savepoint) =>
      enqueueJob(savepoint, {
        orgId,
        name: ERKHET_JOB,
        payload: { logId: log.id },
        runAt: new Date(Date.now() + RETRY_AFTER_MS),
        dedupeKey: log.id,
      }),
    );
  } catch (error) {
    logger.error({ err: error, orgId, logId: log.id }, 'Erkhet retry not queued');
  }

  return log.id;
};

export interface QueuedLog {
  contentId: string;
  logId: string | null;
}

/** `queueSync` for each entry in turn: one transaction runs one statement at a time. */
export const queueAll = (tx: Tx, entries: SyncEntry[]) =>
  entries.reduce<Promise<QueuedLog[]>>(
    async (done, entry) => [
      ...(await done),
      { contentId: entry.contentId, logId: await queueSync(tx, entry) },
    ],
    Promise.resolve([]),
  );

/**
 * Who may take the log: `send` a new or interrupted one, `retry` also a failed
 * one, `job` also one Erkhet never answered.
 */
export type SendMode = 'send' | 'retry' | 'job';

const claimable = (mode: SendMode) => {
  const fresh = and(
    eq(erkhetSyncLogs.status, 'pending'),
    or(isNull(erkhetSyncLogs.sentAt), lt(erkhetSyncLogs.sentAt, STUCK)),
  );

  if (mode === 'send') return fresh;

  if (mode === 'retry') return or(fresh, eq(erkhetSyncLogs.status, 'failed'));

  return or(fresh, and(eq(erkhetSyncLogs.status, 'failed'), isNull(erkhetSyncLogs.response)));
};

const claim = (orgId: string, logId: string, mode: SendMode) =>
  withOrg(orgId, async (tx) => {
    const [log] = await tx
      .update(erkhetSyncLogs)
      .set({ status: 'pending', error: null, sentAt: sql`now()` })
      .where(
        and(eq(erkhetSyncLogs.id, logId), ne(erkhetSyncLogs.status, 'success'), claimable(mode)),
      )
      .returning();

    return log ?? null;
  });

/** The form's values: strings as they are, the rest as JSON. */
const formOf = (request: Request) =>
  Object.fromEntries(
    Object.entries(request)
      .filter(([, value]) => value !== undefined && value !== null)
      .map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)]),
  );

const describe = (error: unknown) =>
  error instanceof Error ? error.message : 'The document could not be built';

/** A deal property gets Erkhet's refusal, when the stage names one. */
const noteOnDeal = (tx: Tx, dealId: string, field: string, text: string) =>
  tx
    .update(deals)
    .set({
      properties: sql`${deals.properties} || jsonb_build_object(${field}::text, ${text}::text)`,
    })
    .where(eq(deals.id, dealId));

const finish = (
  orgId: string,
  logId: string,
  fields: Partial<SyncLog>,
  note?: (tx: Tx) => Promise<unknown>,
) =>
  withOrg(orgId, async (tx) => {
    const [log] = await tx
      .update(erkhetSyncLogs)
      .set({ ...fields, updatedAt: new Date() })
      .where(eq(erkhetSyncLogs.id, logId))
      .returning();

    if (note) await note(tx);

    return log ?? null;
  });

/** Builds the log's document: a deal's or POS order's as it is now, a catalog change's as stored. */
const documentOf = async (orgId: string, log: SyncLog) => {
  if (log.contentType === 'deal') {
    if (!log.stageId) throw new NotSendable('The log names no stage');

    return dealDocument(orgId, log.contentId, log.stageId);
  }

  if (log.contentType === 'pos_order') return posOrderDocument(orgId, log.contentId);

  const settings = await withOrg(orgId, enabledSettings);

  if (!settings) throw new NotSendable('Erkhet is off');

  if (!log.request || typeof log.request !== 'object') throw new NotSendable('Nothing to send');

  const request = z.record(z.string(), z.unknown()).parse(log.request);

  const document: Document = {
    action: log.action,
    request,
    credentials: credentialsOf(settings),
    responseField: null,
  };

  return document;
};

export interface SyncOutcome {
  log: SyncLog | null;
  /** Worth sending again later: Erkhet or core could not be reached. */
  retryable: boolean;
}

/**
 * Sends the log's document to Erkhet and stores what came back. Call it after
 * the change committed, never inside a transaction. Never throws for Erkhet:
 * the outcome is on the log. Returns null for the log when another send has it.
 */
export const runSync = async (
  orgId: string,
  logId: string,
  mode: SendMode,
): Promise<SyncOutcome> => {
  const log = await claim(orgId, logId, mode);

  if (!log) {
    // Another send has it: the job comes back in case that one never reaches Erkhet.
    const [current] = await withOrg(orgId, (tx) =>
      tx
        .select({ status: erkhetSyncLogs.status })
        .from(erkhetSyncLogs)
        .where(eq(erkhetSyncLogs.id, logId)),
    );

    return { log: null, retryable: mode === 'job' && current?.status === 'pending' };
  }

  let document: Document;

  try {
    document = await documentOf(orgId, log);
  } catch (error) {
    logger.warn({ err: error, orgId, logId }, 'Erkhet document not built');

    const unreachable = error instanceof ORPCError && error.code === 'SERVICE_UNAVAILABLE';

    return {
      log: await finish(orgId, logId, { status: 'failed', error: describe(error), response: null }),
      retryable: unreachable,
    };
  }

  const { action, request, credentials, responseField } = document;

  const result = await sendMessage(
    credentials.url,
    messageBody(action, { ...authOf(credentials), ...formOf(request) }),
  );

  const stored = { action, request, sentAt: new Date() };

  if (result.ok) {
    return {
      log: await finish(orgId, logId, { ...stored, status: 'success', response: result.response }),
      retryable: false,
    };
  }

  logger.warn({ orgId, logId, action, error: result.error }, 'Erkhet refused or was not reached');

  const note =
    responseField && log.contentType === 'deal' && result.reached
      ? (tx: Tx) => noteOnDeal(tx, log.contentId, responseField, result.error)
      : undefined;

  return {
    log: await finish(
      orgId,
      logId,
      {
        ...stored,
        status: 'failed',
        error: result.error,
        response: result.reached ? (result.response ?? {}) : null,
      },
      note,
    ),
    retryable: !result.reached,
  };
};

/** `runSync` right after the change, logging what went wrong. */
export const sendQuietly = (orgId: string, logId: string) =>
  runSync(orgId, logId, 'send').catch((error: unknown) => {
    logger.error({ err: error, orgId, logId }, 'Erkhet sync failed');
  });
