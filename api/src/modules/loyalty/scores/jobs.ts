import type { PluginJobDelivery } from '@erxes/core-contract';
import { enqueueJob } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { type Tx, withOrg } from '#/db/client.ts';
import { deals } from '#/db/schema/deals.ts';
import { loyaltySettlements, SETTLED_TARGETS } from '#/db/schema/loyalty.ts';
import { posOrders } from '#/db/schema/pos.ts';
import { LOYALTY_SETTLE_JOB } from '#/loyalty-manifest.ts';
import { logger } from '#/logger.ts';
import { Id } from '#/modules/shared.ts';
import { beat, claimPass, endPass } from './healRuns.ts';
import { restate } from './restate.ts';
import { LEASE_MS, type Target, TILL_HOLD_MS } from './settlements.ts';

// A record's points follow it from a job: queued in the transaction that changes the record, so
// it exists exactly when the change commits, and retried by core until it lands. The hourly
// healing pass restates what changed lately too, so a lost job, or a save that paid points and
// never finished, fixes itself.

const Payload = z.object({ targetType: z.enum(SETTLED_TARGETS), targetId: Id });

/** In the record's transaction: its points are restated once it commits. */
export const queueRestate = (tx: Tx, orgId: string, target: Target) =>
  enqueueJob(tx, { orgId, name: LOYALTY_SETTLE_JOB, payload: { ...target } });

/**
 * After a change that committed on its own (a deal's lines): its points are restated by a job.
 * A failure is logged; the healing pass restates the record within the hour.
 */
export const queueRestateQuietly = (orgId: string, target: Target) =>
  withOrg(orgId, (tx) => queueRestate(tx, orgId, target)).catch((error: unknown) => {
    logger.error(
      { err: error, orgId, ...target },
      'loyalty restate not queued; the healing pass will',
    );
  });

/** `loyalty.settle`: restates one record; throws while core is out of reach, so core retries. */
export const runSettleJob = async (job: PluginJobDelivery) => {
  const payload = Payload.safeParse(job.payload);

  if (!payload.success) {
    logger.error({ jobId: job.jobId, payload: job.payload }, 'loyalty settle job payload invalid');

    return;
  }

  await restate(job.orgId, payload.data);
};

/** How far back the healing pass looks: three hourly runs see each change. */
const WINDOW_MS = 3 * 60 * 60_000;

/** The records the pass reads at a time, in order, until a page comes back short. */
const PAGE = 500;

const Row = z.object({ targetType: z.enum(SETTLED_TARGETS), targetId: z.string() });

type Due = z.infer<typeof Row>;

/**
 * What the pass restates, a page at a time after `after`: deals and paid POS orders changed lately
 * that can move points, the records whose leases their save or till no longer owns (`LEASE_MS`,
 * `TILL_HOLD_MS`), and the records that are gone while core still holds points for them; a sale
 * still at its till isn't gone. Each record once, in order.
 */
const dueTargets = (orgId: string, now: Date, after: Due | null) =>
  withOrg(orgId, async (tx) => {
    const since = new Date(now.getTime() - WINDOW_MS);
    const stale = new Date(now.getTime() - LEASE_MS);
    const tillStale = new Date(now.getTime() - TILL_HOLD_MS);

    const s = loyaltySettlements;

    // A POS order's key while the order isn't in sales paid: the till's.
    const atTill = sql`(${s.targetType} = 'pos_order' and not exists (select 1 from ${posOrders}
      where ${posOrders.id} = ${s.targetId} and ${posOrders.paidAt} is not null))`;

    const { rows } = await tx.execute(sql`
      select "targetType", "targetId" from (
      select 'deal' as "targetType", ${deals.id} as "targetId"
      from ${deals}
      where ${deals.updatedAt} > ${since}
        and (${deals.customerId} is not null or ${deals.companyId} is not null or exists (
          select 1 from ${s} where ${s.targetType} = 'deal' and ${s.targetId} = ${deals.id}))
      union
      select 'pos_order', ${posOrders.id}
      from ${posOrders}
      where ${posOrders.updatedAt} > ${since} and ${posOrders.paidAt} is not null
      union
      select ${s.targetType}, ${s.targetId}
      from ${s}
      where ${s.wantedAt} < (case when ${atTill} then ${tillStale}::timestamptz else ${stale}::timestamptz end)
        or (${s.targetType} = 'deal'
          and not exists (select 1 from ${deals} where ${deals.id} = ${s.targetId}))
        or (${s.targetType} = 'pos_order' and ${s.wantedAt} is null
          and not exists (select 1 from ${posOrders} where ${posOrders.id} = ${s.targetId}))
      ) due
      where ${after ? sql`("targetType", "targetId") > (${after.targetType}, ${after.targetId})` : sql`true`}
      order by "targetType", "targetId"
      limit ${PAGE}
    `);

    return z.array(Row).parse(rows);
  });

/** Core out of reach: the whole pass waits for the next hour. */
const unreachable = (error: unknown) =>
  error instanceof ORPCError && (error.status >= 500 || error.code === 'SERVICE_UNAVAILABLE');

/** One run of the pass: its id, for its beats, and the time it reads what is due at. */
interface Run {
  orgId: string;
  runId: string;
  now: Date;
}

/** Restates `due` in order while the run holds the pass; false once another one took over. */
const restateEach = async (run: Run, due: Due[]): Promise<boolean> => {
  const [target, ...rest] = due;

  if (!target) return true;

  try {
    await restate(run.orgId, target);
  } catch (error) {
    if (unreachable(error)) throw error;

    logger.error(
      { err: error, orgId: run.orgId, ...target },
      'loyalty healing pass skipped a record',
    );
  }

  return (await beat(run.orgId, run.runId)) && restateEach(run, rest);
};

/** Restates what is due after `after`, a page at a time, until a page comes back short. */
const healFrom = async (run: Run, after: Due | null): Promise<void> => {
  const page = await dueTargets(run.orgId, run.now, after);
  const last = page.at(-1);

  if ((await restateEach(run, page)) && page.length === PAGE && last) await healFrom(run, last);
};

/**
 * `loyalty.heal`, hourly per organisation: restates every record that is due, a record named
 * twice (changed lately and leased) once. One pass at a time: a delivery that finds one running
 * leaves it be. Core out of reach ends the pass, which the next hour runs again; a record that
 * fails otherwise is logged and the pass goes on.
 */
export const heal = async (orgId: string, now = new Date()) => {
  const runId = await claimPass(orgId);

  if (!runId) {
    logger.info({ orgId }, 'loyalty healing pass already running');

    return;
  }

  try {
    await healFrom({ orgId, runId, now }, null);
  } finally {
    await endPass(orgId, runId);
  }
};

/** `loyalty.heal` as core delivers it. */
export const runHealJob = (job: PluginJobDelivery) => heal(job.orgId);
