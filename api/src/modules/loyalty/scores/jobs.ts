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
import { Id, mapInSequence } from '#/modules/shared.ts';
import { restate } from './restate.ts';
import { LEASE_MS, type Target } from './settlements.ts';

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

/** The most records one pass restates; the next runs pick up the rest. */
const PASS_LIMIT = 500;

const Row = z.object({
  targetType: z.enum(SETTLED_TARGETS),
  targetId: z.string(),
  forced: z.boolean(),
});

/**
 * What the pass restates: deals and paid POS orders changed lately that can move points, the
 * records a save leased payments for and never finished (`forced`), and the records that are
 * gone while core still holds points for them.
 */
const dueTargets = (orgId: string, now: Date) =>
  withOrg(orgId, async (tx) => {
    const since = new Date(now.getTime() - WINDOW_MS);
    const stale = new Date(now.getTime() - LEASE_MS);

    const s = loyaltySettlements;

    const { rows } = await tx.execute(sql`
      select 'deal' as "targetType", ${deals.id} as "targetId", false as forced
      from ${deals}
      where ${deals.updatedAt} > ${since}
        and (${deals.customerId} is not null or exists (
          select 1 from ${s} where ${s.targetType} = 'deal' and ${s.targetId} = ${deals.id}))
      union
      select 'pos_order', ${posOrders.id}, false
      from ${posOrders}
      where ${posOrders.updatedAt} > ${since} and ${posOrders.paidAt} is not null
      union
      select ${s.targetType}, ${s.targetId}, coalesce(bool_or(${s.wantedAt} < ${stale}), false)
      from ${s}
      where ${s.wantedAt} < ${stale}
        or (${s.targetType} = 'deal'
          and not exists (select 1 from ${deals} where ${deals.id} = ${s.targetId}))
        or (${s.targetType} = 'pos_order'
          and not exists (select 1 from ${posOrders} where ${posOrders.id} = ${s.targetId}))
      group by ${s.targetType}, ${s.targetId}
      limit ${PASS_LIMIT}
    `);

    return z.array(Row).parse(rows);
  });

/** Core out of reach: the whole pass waits for the next hour. */
const unreachable = (error: unknown) =>
  error instanceof ORPCError && (error.status >= 500 || error.code === 'SERVICE_UNAVAILABLE');

/**
 * `loyalty.heal`, hourly per organisation: restates what is due. Core out of reach ends the pass,
 * which the next hour runs again; a record that fails otherwise is logged and the pass goes on.
 */
export const heal = async (orgId: string, now = new Date()) => {
  const targets = await dueTargets(orgId, now);

  // A record named twice (changed lately and leased) is restated once, forced.
  const merged = new Map<string, z.infer<typeof Row>>();

  for (const row of targets) {
    const key = `${row.targetType}:${row.targetId}`;

    merged.set(key, { ...row, forced: row.forced || Boolean(merged.get(key)?.forced) });
  }

  await mapInSequence([...merged.values()], async ({ forced, ...target }) => {
    try {
      await restate(orgId, target, { force: forced });
    } catch (error) {
      if (unreachable(error)) throw error;

      logger.error({ err: error, orgId, ...target }, 'loyalty healing pass skipped a record');
    }
  });
};

/** `loyalty.heal` as core delivers it. */
export const runHealJob = (job: PluginJobDelivery) => heal(job.orgId);
