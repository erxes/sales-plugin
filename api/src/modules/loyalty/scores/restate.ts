import { tiersByThreshold } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { and, eq, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { loyaltySalePoints } from '#/db/schema/loyalty.ts';
import { logger } from '#/logger.ts';
import { inSequence } from '#/modules/shared.ts';
import { type Program, salesPrograms } from '../programs.ts';
import type { PointOwner } from '../schemas.ts';
import { setOwnerTier } from '../tiers.ts';
import { tierForPurchase } from './bands.ts';
import { activeCampaign } from './campaigns.service.ts';
import { type EarnRequest, evaluateEarn, prepareCampaignEarn } from './earn.ts';
import { type Plan, planOf, spendsOf } from './plan.ts';
import {
  keepRow,
  type PointsRow,
  rowsOf,
  settle,
  type Target,
  underPointsLock,
} from './standing.ts';

// Restating a record: what it stands for now (`plan.ts`) is kept row by row, then core is made to
// match (`standing.ts`). A record's points follow its owner: a payment of another owner goes back,
// and so does an earning of a contact the record no longer has. Earnings under a campaign its stage
// no longer names stand, as earned points stay until a refund stage takes them back.

const isOwner = (row: Pick<PointsRow, 'ownerType' | 'ownerId'>, owner: PointOwner | null) =>
  owner !== null && row.ownerType === owner.ownerType && row.ownerId === owner.ownerId;

/**
 * What a payment of `amount` from the programme costs when it stood at `stood` (points paying an
 * amount). The part still paid keeps the price it was paid at; a raise pays the rest at the
 * programme's point value now, rounded up to a whole point. Null: its programme is gone from what
 * core lists for sales, so only an unchanged payment has a price.
 */
export const pointsPaying = (
  stood: { points: number; amount: number },
  amount: number,
  program: Pick<Program, 'pointValue'> | undefined,
) => {
  if (amount === stood.amount) return stood.points;

  if (amount < stood.amount) {
    const share = BigInt(stood.points) * BigInt(amount);
    const whole = BigInt(stood.amount);

    return Number((share + whole - 1n) / whole);
  }

  if (!program) return null;

  return stood.points + Math.ceil((amount - stood.amount) / program.pointValue);
};

/**
 * Keeps what the record pays from each programme, for its owner; what it no longer pays, or paid
 * for another owner, wants nothing. Answers the payments it raised.
 */
export const keepSpends = async (
  tx: Tx,
  orgId: string,
  target: Target,
  plan: Plan,
  programs: Program[],
) => {
  const rows = (await rowsOf(tx, target)).filter((row) => row.kind === 'spend');
  const spends = spendsOf(plan);
  const owner = plan.owner;
  const raised: { programId: string; amount: number; points: number; stood: number }[] = [];

  if (owner) {
    await inSequence(spends, async (spend) => {
      const row = rows.find(
        (candidate) => candidate.ref === spend.programId && isOwner(candidate, owner),
      );

      const stood = { points: row?.points ?? 0, amount: row?.amount ?? 0 };
      const program = programs.find((candidate) => candidate.id === spend.programId);
      const points = pointsPaying(stood, spend.amount, program);

      if (points === null) {
        logger.warn({ orgId, ...target, programId: spend.programId }, 'points payment not priced');

        return;
      }

      if (points > stood.points) raised.push({ ...spend, points, stood: stood.points });

      await keepRow(
        tx,
        orgId,
        target,
        { kind: 'spend', ref: spend.programId, ...owner },
        { programId: spend.programId, points, amount: spend.amount },
      );
    });
  }

  const paying = (row: PointsRow) =>
    isOwner(row, owner) && spends.some((spend) => spend.programId === row.ref);

  await inSequence(
    rows.filter((row) => !paying(row) && row.points > 0),
    (row) => keepRow(tx, orgId, target, row, { programId: row.programId, points: 0, amount: 0 }),
  );

  return raised;
};

/**
 * One restate of an owner's first purchases at a time until it commits, so the second sees what
 * the first earned.
 */
const lockOwner = (tx: Tx, owner: PointOwner) =>
  tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`sales.loyalty_owner:${owner.ownerType}:${owner.ownerId}`}, 0))`,
  );

/** What the record earns under one campaign now, on the basis it first earned with. */
const earnUnder = async (
  tx: Tx,
  orgId: string,
  target: Target,
  {
    plan,
    owner,
    programs,
    row,
  }: { plan: Plan; owner: PointOwner; programs: Program[]; row: PointsRow | undefined },
  campaignId: string,
) => {
  const campaign = await activeCampaign(tx, campaignId);

  if (!row && campaign.earnTable.rows.some((earnRow) => earnRow.conditions.firstPurchase)) {
    await lockOwner(tx, owner);
  }

  const request: EarnRequest = {
    campaignId,
    owner,
    purchase: plan.purchase,
    target,
    basis: row?.basis ?? null,
  };

  const prepared = await prepareCampaignEarn(orgId, campaign, request, programs);

  return { program: prepared.program, earned: await evaluateEarn(tx, request, prepared) };
};

/**
 * Keeps what the record earns under each campaign where it stands, for its owner alone; a contact
 * it no longer has, or a record that stands for nothing now, earns nothing. A campaign that can't
 * earn (not active, its programme gone or archived) leaves what stood, and says why in the log.
 */
const keepEarns = async (
  tx: Tx,
  orgId: string,
  target: Target,
  plan: Plan,
  programs: Program[],
) => {
  const rows = (await rowsOf(tx, target)).filter((row) => row.kind === 'earn');
  const owner = plan.cleared ? null : plan.owner;
  const kept = plan.cleared ? [] : plan.contacts;

  // A campaign the record earns under now earns its owner once: what another contact earned
  // under it moves to the owner. Under the others, what a contact of the record earned stands.
  const stands = (row: PointsRow) =>
    plan.earns.includes(row.ref)
      ? isOwner(row, owner)
      : kept.some((contact) => isOwner(row, contact));

  await inSequence(
    rows.filter((row) => !stands(row) && row.points > 0),
    (row) => keepRow(tx, orgId, target, row, { programId: row.programId, points: 0, amount: 0 }),
  );

  if (!owner) return;

  await inSequence(plan.earns, async (campaignId) => {
    const row = rows.find((candidate) => candidate.ref === campaignId && isOwner(candidate, owner));

    try {
      const { program, earned } = await earnUnder(
        tx,
        orgId,
        target,
        { plan, owner, programs, row },
        campaignId,
      );

      await keepRow(
        tx,
        orgId,
        target,
        { kind: 'earn', ref: campaignId, ...owner },
        {
          programId: program.id,
          points: earned.points,
          amount: earned.amount,
          basis: earned.basis ?? row?.basis ?? null,
        },
      );
    } catch (error) {
      if (!(error instanceof ORPCError) || error.status >= 500) throw error;

      logger.warn(
        { err: error, orgId, ...target, campaignId },
        'campaign earns the record nothing',
      );
    }
  });
};

/**
 * The tier the record's amount sets, keeping a higher one where the rule says so. Set once per
 * tier the record sets: a restate that would set the same again leaves a tier a member set by
 * hand since. A programme whose tiers follow points earned is core's to set.
 */
const applyTier = async (
  tx: Tx,
  orgId: string,
  target: Target,
  plan: Plan,
  programs: Program[],
) => {
  const rule = plan.tier;
  const owner = plan.owner;
  const program = programs.find((candidate) => candidate.id === rule?.programId);

  if (!rule || !owner || plan.cleared || !program || program.archived) return;

  if (tiersByThreshold(program.tiers)) return;

  const outcome = tierForPurchase(program.tiers, rule, plan.purchase.totalAmount);

  if ('skip' in outcome) return;

  const key = { kind: 'tier' as const, ref: program.id, ...owner };

  const [row] = (await rowsOf(tx, target)).filter(
    (candidate) =>
      candidate.kind === 'tier' && candidate.ref === program.id && isOwner(candidate, owner),
  );

  if (row?.tier === outcome.tier) return;

  try {
    await setOwnerTier(orgId, { program, owner, tier: outcome.tier, onlyUp: rule.onlyUpgrade });
    await keepRow(tx, orgId, target, key, { programId: program.id, tier: outcome.tier });
  } catch (error) {
    if (!(error instanceof ORPCError) || error.status >= 500) throw error;

    logger.warn({ err: error, orgId, ...target, programId: program.id }, 'tier not set');
  }
};

/** Whether working out the rows asks core for its programmes. */
const asksPrograms = (plan: Plan) =>
  Boolean(plan.owner) &&
  !plan.cleared &&
  (plan.spends.length > 0 || plan.earns.length > 0 || plan.tier !== null);

/** `restate` on `tx`, which holds the record's lock. */
const restateLocked = async (tx: Tx, orgId: string, target: Target) => {
  const plan = await planOf(tx, orgId, target);
  const programs = asksPrograms(plan) ? await salesPrograms(orgId) : [];

  await keepSpends(tx, orgId, target, plan, programs);
  await keepEarns(tx, orgId, target, plan, programs);
  await settle(tx, orgId, target);
  await applyTier(tx, orgId, target, plan, programs);

  // A record that is gone sets no tier again.
  if (plan.gone) {
    await tx
      .delete(loyaltySalePoints)
      .where(
        and(
          eq(loyaltySalePoints.targetType, target.targetType),
          eq(loyaltySalePoints.targetId, target.targetId),
          eq(loyaltySalePoints.kind, 'tier'),
        ),
      );
  }
};

/**
 * Makes core match the record now. A refusal is logged and the rest go on; core out of reach
 * throws, so the job that called it runs again. One at a time per record (`underPointsLock`).
 * Call it outside a transaction.
 */
export const restate = (orgId: string, target: Target) =>
  underPointsLock(orgId, target, (tx) => restateLocked(tx, orgId, target));

/** `restate`, logging a failure: what core stands at waits for the record's next job. */
export const restateQuietly = (orgId: string, target: Target) =>
  restate(orgId, target).catch((error: unknown) => {
    logger.error({ err: error, orgId, ...target }, 'loyalty points not restated');
  });
