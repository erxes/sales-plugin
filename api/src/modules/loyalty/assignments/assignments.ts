import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { audit } from '#/db/core-functions.ts';
import { loyaltyAssignments } from '#/db/schema/assignments.ts';
import { callsCore, reads, readsCore, writes } from '#/orpc.ts';
import { CountedCursorPage, CursorPage, found, Id } from '#/modules/shared.ts';
import { Owner } from '../schemas.ts';
import { programsNamed } from '../programs.ts';
import {
  assertEditable,
  assignmentColumns,
  assignmentFor,
  assignmentValues,
  audienceValues,
  conflict,
  type LoyaltyAssignment,
} from './assignments.service.ts';
import { reachOf } from './audience.ts';
import { assignmentPage, awardPage, ownerAwards, runPage, withTotals } from './queries.ts';
import { prepareReward } from './rewards.ts';
import { isDue, queueBatch, runningRun, startRun, stopRun } from './queue.ts';
import {
  AssignmentAward,
  AssignmentFields,
  AssignmentFilters,
  AssignmentRow,
  AssignmentRun,
  Audience,
  AwardFilters,
  OwnerAward,
  Reach,
  UpdateAssignment,
} from './schemas.ts';

// Loyalty assignments: a member gives a reward (points, a coupon, a voucher, a tier) to an
// audience (a segment or picked owners), once or daily. A draft never runs; activating it runs it
// on its schedule, a batch at a time in jobs (`run.ts`), and each owner gets it once. Points and
// tiers go into core's programmes, so saving and starting one ask core for its programme first.

const view = permission('loyalty.view');
const manage = permission('loyalty_assignment.manage');

const Limit = z.int().min(1).max(100).default(30);

const ById = z.object({ id: Id });

/** The assignment as the procedures answer it: with what it gave so far. */
const rowOf = async (tx: Tx, assignment: LoyaltyAssignment) => {
  const [row] = await withTotals(tx, [assignment]);

  return found('loyalty assignment')(row ? [row] : []);
};

const record = (tx: Tx, userId: string, assignment: LoyaltyAssignment, action: string) =>
  audit(tx, userId, {
    action: `loyalty_assignment.${action}`,
    targetType: 'loyalty_assignment',
    targetId: assignment.id,
    label: assignment.title,
  });

/** Sets the status, by the member. */
const setStatus = async (tx: Tx, userId: string, id: string, status: LoyaltyAssignment['status']) =>
  found('loyalty assignment')(
    await tx
      .update(loyaltyAssignments)
      .set({ status, updatedBy: userId })
      .where(eq(loyaltyAssignments.id, id))
      .returning(assignmentColumns),
  );

/** Newest first, by cursor; `filter` holds the filter bar's conditions. */
const list = reads(view)
  .route({
    summary: 'List assignments with their award totals, newest first, searched by title, paged',
  })
  .input(AssignmentFilters.extend({ cursor: Id.optional(), limit: Limit }))
  .output(CountedCursorPage(AssignmentRow))
  .handler(({ input, context: { tx, member } }) => assignmentPage(tx, member.userId, input));

const get = reads(view)
  .route({ summary: 'Get one assignment with how many owners it awarded, skipped and failed' })
  .input(ById)
  .output(AssignmentRow)
  .handler(async ({ input, context: { tx } }) => rowOf(tx, await assignmentFor(tx, input.id)));

/** The programme a saved assignment names, read before core is asked for it. */
const programOf = (orgId: string, id: string) =>
  withOrg(orgId, async (tx) => (await assignmentFor(tx, id)).programId);

/** A new assignment is a draft: nothing runs until it is activated. */
const create = callsCore(manage)
  .route({
    summary: 'Create a draft assignment giving an audience points, a coupon, a voucher or a tier',
  })
  .input(AssignmentFields)
  .output(AssignmentRow)
  .handler(async ({ input, context: { member, inOrg } }) => {
    const programs = await programsNamed(member.orgId, [input.programId]);

    return inOrg(async (tx) => {
      const values = await assignmentValues(tx, input, programs);

      const assignment = found('loyalty assignment')(
        await tx
          .insert(loyaltyAssignments)
          .values({ ...values, orgId: member.orgId, createdBy: member.userId })
          .returning(assignmentColumns),
      );

      await record(tx, member.userId, assignment, 'created');

      return rowOf(tx, assignment);
    });
  });

/** Every field changes while it is a draft; once it has reached owners, its reward stays. */
const update = callsCore(manage)
  .route({ summary: 'Change an assignment; once it has reached owners its reward stays fixed' })
  .input(UpdateAssignment)
  .output(AssignmentRow)
  .handler(async ({ input: { id, ...fields }, context: { member, inOrg } }) => {
    const programs = await programsNamed(member.orgId, [fields.programId]);

    return inOrg(async (tx) => {
      const previous = await assignmentFor(tx, id, true);
      const values = await assignmentValues(tx, fields, programs);

      await assertEditable(tx, previous, values);

      const assignment = found('loyalty assignment')(
        await tx
          .update(loyaltyAssignments)
          .set({ ...values, updatedBy: member.userId })
          .where(eq(loyaltyAssignments.id, id))
          .returning(assignmentColumns),
      );

      await record(tx, member.userId, assignment, 'changed');

      return rowOf(tx, assignment);
    });
  });

/**
 * Starts it on its schedule: a run now when it is due, or at its time. A paused run carries on
 * where it stopped. A finished one-off runs again only by Run now.
 */
const activate = callsCore(manage)
  .route({
    summary: 'Activate an assignment to run on its schedule, now if due; a paused run resumes',
  })
  .input(ById)
  .output(AssignmentRow)
  .handler(async ({ input, context: { member, inOrg } }) => {
    const programs = await programsNamed(member.orgId, [await programOf(member.orgId, input.id)]);

    return inOrg(async (tx) => {
      const previous = await assignmentFor(tx, input.id, true);
      const now = new Date();

      if (previous.status === 'active') return rowOf(tx, previous);

      if (previous.status === 'archived') throw conflict('An archived assignment can’t run');

      if (previous.status === 'done' && previous.schedule === 'once') {
        throw conflict('It has run: Run now runs it again');
      }

      if (previous.endsAt && previous.endsAt <= now) throw conflict('Its end date has passed');

      const going = await runningRun(tx, previous.id);
      const firstRun = previous.runAt && previous.runAt > now ? previous.runAt : now;

      // Its reward must be there when its run comes: now for a paused run, else its first run.
      await prepareReward(tx, previous, programs, going ? now : firstRun);

      const assignment = await setStatus(tx, member.userId, previous.id, 'active');

      if (going) await queueBatch(tx, member.orgId, going, true);
      else if (isDue(assignment, now))
        await startRun(tx, member.orgId, assignment.id, member.userId);

      await record(tx, member.userId, assignment, 'activated');

      return rowOf(tx, await assignmentFor(tx, assignment.id));
    });
  });

/** Back to a draft: nothing new starts, and a run going waits where it is until it is active again. */
const pause = writes(manage)
  .route({ summary: 'Pause an active assignment back to a draft; a run going waits where it is' })
  .input(ById)
  .output(AssignmentRow)
  .handler(async ({ input, context: { tx, member } }) => {
    const previous = await assignmentFor(tx, input.id, true);

    if (previous.status !== 'active') throw conflict('Only an active assignment can pause');

    const assignment = await setStatus(tx, member.userId, previous.id, 'draft');

    await record(tx, member.userId, assignment, 'paused');

    return rowOf(tx, assignment);
  });

/** For good: it never runs again and a run going stops; its awards and runs stay. */
const archive = writes(manage)
  .route({ summary: 'Archive an assignment for good and stop its run; its awards and runs stay' })
  .input(ById)
  .output(AssignmentRow)
  .handler(async ({ input, context: { tx, member } }) => {
    const previous = await assignmentFor(tx, input.id, true);

    if (previous.status === 'archived') return rowOf(tx, previous);

    const going = await runningRun(tx, previous.id);

    if (going) await stopRun(tx, going.id, 'Archived before it finished');

    const assignment = await setStatus(tx, member.userId, previous.id, 'archived');

    await record(tx, member.userId, assignment, 'archived');

    return rowOf(tx, assignment);
  });

/**
 * A run now, outside the schedule: it reaches newcomers and tries again those skipped or failed
 * before; owners awarded already are left alone.
 */
const runNow = callsCore(manage)
  .route({
    summary: 'Run an assignment now, off schedule, for new owners and those skipped or failed',
  })
  .input(ById)
  .output(AssignmentRun)
  .handler(async ({ input, context: { member, inOrg } }) => {
    const programs = await programsNamed(member.orgId, [await programOf(member.orgId, input.id)]);

    return inOrg(async (tx) => {
      const assignment = await assignmentFor(tx, input.id, true);

      if (assignment.status === 'draft') throw conflict('Activate it first');

      if (assignment.status === 'archived') throw conflict('An archived assignment can’t run');

      if (await runningRun(tx, assignment.id)) throw conflict('It is running already');

      await prepareReward(tx, assignment, programs);

      const run = await startRun(tx, member.orgId, assignment.id, member.userId);

      await record(tx, member.userId, assignment, 'run');

      return run;
    });
  });

/** How many owners an audience reaches now, saved or not, and the first few. */
const preview = readsCore(view)
  .route({
    summary: 'Count how many owners an audience reaches now, saved or not, with the first few',
  })
  .input(Audience)
  .output(Reach)
  .handler(({ input, context: { member } }) => reachOf(member.orgId, audienceValues(input)));

const runs = reads(view)
  .route({ summary: "List an assignment's runs, newest first, paged" })
  .input(z.object({ assignmentId: Id, cursor: Id.optional(), limit: Limit }))
  .output(CursorPage(AssignmentRun))
  .handler(({ input, context: { tx } }) => runPage(tx, input));

/** What each owner got, or why not; one run's or one status's when given. */
const awards = reads(view)
  .route({
    summary: 'List what each owner got from an assignment, or why not, newest first, paged, by run',
  })
  .input(AwardFilters.extend({ cursor: Id.optional(), limit: Limit }))
  .output(CountedCursorPage(AssignmentAward))
  .handler(({ input, context: { tx } }) => awardPage(tx, input));

/** What one owner got from assignments, newest first, for their loyalty account. */
const ofOwner = reads(view)
  .route({ summary: 'List what one owner got from assignments, newest first' })
  .input(Owner.extend({ limit: z.int().min(1).max(200).default(100) }))
  .output(z.array(OwnerAward))
  .handler(({ input: { limit, ...owner }, context: { tx } }) => ownerAwards(tx, owner, limit));

export const loyaltyAssignmentProcedures = {
  list,
  get,
  create,
  update,
  activate,
  pause,
  archive,
  runNow,
  preview,
  runs,
  awards,
  ownerAwards: ofOwner,
};
