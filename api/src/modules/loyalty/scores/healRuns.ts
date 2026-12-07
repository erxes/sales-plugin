import { randomUUID } from 'node:crypto';
import { eq, lt } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { loyaltyHealRuns } from '#/db/schema/loyalty.ts';

// One healing pass at a time per organisation (`loyaltyHealRuns`). Each step is its own short
// transaction, so a pass holds no connection between its records.

/** How long a pass may go without a beat before the next one takes over: its process ended. */
const STALE_MS = 5 * 60_000;

const r = loyaltyHealRuns;

/** Claims the organisation's pass for a new run; null while another one runs. */
export const claimPass = (orgId: string) =>
  withOrg(orgId, async (tx) => {
    const runId = randomUUID();
    const now = new Date();

    const [claimed] = await tx
      .insert(r)
      .values({ orgId, runId, beatAt: now })
      .onConflictDoUpdate({
        target: r.orgId,
        set: { runId, beatAt: now },
        setWhere: lt(r.beatAt, new Date(now.getTime() - STALE_MS)),
      })
      .returning({ runId: r.runId });

    return claimed ? runId : null;
  });

/** After each record: the run goes on, unless another pass took over (false). */
export const beat = (orgId: string, runId: string) =>
  withOrg(orgId, async (tx) => {
    const beaten = await tx
      .update(r)
      .set({ beatAt: new Date() })
      .where(eq(r.runId, runId))
      .returning({ id: r.id });

    return beaten.length > 0;
  });

/** The run is over: the next delivery starts a pass. */
export const endPass = (orgId: string, runId: string) =>
  withOrg(orgId, (tx) => tx.delete(r).where(eq(r.runId, runId)));
