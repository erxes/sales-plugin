import { passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { z } from 'zod';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { inSequence } from '#/modules/shared.ts';
import { liveProgram, salesPrograms } from '../programs.ts';
import type { PointOwner } from '../schemas.ts';
import { queueRestate } from './jobs.ts';
import { type Plan, planOf, spendsOf } from './plan.ts';
import { keepSpends, restateQuietly } from './restate.ts';
import { lockPoints, rowsOf, settle, type Target } from './standing.ts';

// Paying with points before a save commits: the save's last step pays in core what the record
// pays more with points, so core refusing stops the save. A save that fails after core took the
// points gives them back (`payingPoints`); one that never finishes leaves a job behind that does.

/** How long a save may take before the job queued ahead of its points checks them. */
const SAVE_MS = 5 * 60_000;

const refuse = (message: string) => new ORPCError('BAD_REQUEST', { message });

/** The owner's balance in the programme, as core holds it now. */
export const balanceOf = async (orgId: string, owner: PointOwner, programId: string) => {
  const { data } = await core
    .forOrg(orgId)
    .loyalty.balance({ ...owner, programId })
    .catch(passCoreError('loyalty'));

  return data[0]?.balance ?? 0;
};

/**
 * A raised payment's rules, from its payment type: points pay once the owner's balance reaches
 * `minBalance` (counting what the record already pays from it), and at most `maxShare`% of the
 * sale.
 */
const checkRules = async (
  orgId: string,
  plan: Plan & { owner: PointOwner },
  raised: { programId: string; amount: number; stood: number },
) => {
  const type = plan.types.find((candidate) => candidate.programId === raised.programId);
  const title = type?.title || 'Points';

  if (type?.maxShare && raised.amount * 100 > plan.totalAmount * type.maxShare) {
    throw refuse(`${title} pays at most ${String(type.maxShare)}% of a sale`);
  }

  if (type?.minBalance) {
    const balance = (await balanceOf(orgId, plan.owner, raised.programId)) + raised.stood;

    if (balance < type.minBalance) {
      throw refuse(`${title} pays once the balance reaches ${String(type.minBalance)} points`);
    }
  }
};

const Insufficient = z.object({ available: z.number() });

/** Core's refusal, in words a member acts on. */
export const refusalOf = (error: unknown) => {
  if (!(error instanceof ORPCError) || error.code !== 'INSUFFICIENT_POINTS') return error;

  const data = Insufficient.safeParse(error.data);

  return refuse(
    `Not enough points: ${data.success ? String(data.data.available) : 'fewer'} available`,
  );
};

/** A save about to pay more with points before its job is queued: `payingPoints` queues it. */
class Unguarded extends Error {}

/**
 * The last step of a save that may pay with points, in its transaction, once the record is
 * written: what it pays more with points (by its payment types' rules) is paid in core now,
 * under the record's lock, and a refusal stops the save. Lowered payments and the rest follow in
 * the record's job, queued here. `guarded`: `payingPoints` has queued the job that gives the
 * points back if the save never finishes; until it has, a save that pays more stops here.
 */
export const payPointsFirst = async (tx: Tx, orgId: string, target: Target, guarded: boolean) => {
  await lockPoints(tx, target);

  const plan = await planOf(tx, target);
  const spends = spendsOf(plan);
  const programs = spends.length ? await salesPrograms(orgId) : [];
  const rows = await rowsOf(tx, target);
  const owner = plan.owner;

  // A payment raised from a programme that is gone or archived can't be paid.
  for (const spend of spends) {
    const row = rows.find(
      (candidate) =>
        candidate.kind === 'spend' &&
        candidate.ref === spend.programId &&
        candidate.ownerType === owner?.ownerType &&
        candidate.ownerId === owner.ownerId,
    );

    if (spend.amount > (row?.amount ?? 0)) liveProgram(programs, spend.programId);
  }

  const raised = await keepSpends(tx, orgId, target, plan, programs);

  if (raised.length && owner) {
    await inSequence(raised, (one) => checkRules(orgId, { ...plan, owner }, one));

    if (!guarded) throw new Unguarded();

    await settle(tx, orgId, target, {
      only: (write) => write.kind === 'spend',
      strict: true,
    }).catch((error: unknown) => {
      throw refusalOf(error);
    });
  }

  await queueRestate(tx, orgId, target);
};

/**
 * Runs a save that may pay with points (`save(guarded)` ends with `payPointsFirst` in its
 * transaction). One that pays more stops before core takes them, and runs again once the job
 * that gives them back if it never finishes is queued, in a transaction of its own: a save holds
 * one connection at a time. One that fails after core took points gives them back.
 */
export const payingPoints = async <T>(
  orgId: string,
  target: Target,
  save: (guarded: boolean) => Promise<T>,
) => {
  try {
    return await save(false);
  } catch (error) {
    if (!(error instanceof Unguarded)) throw error;
  }

  await withOrg(orgId, (tx) => queueRestate(tx, orgId, target, new Date(Date.now() + SAVE_MS)));

  try {
    return await save(true);
  } catch (error) {
    await restateQuietly(orgId, target);

    throw error;
  }
};
