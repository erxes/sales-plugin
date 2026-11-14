import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError, os } from '@orpc/server';
import type { Permission } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';

/** Work that needs the change committed first, such as a call to core. */
export type FollowUp = () => Promise<unknown>;

/** server.ts has verified the session token: `context.member` is the signed-in member. */
export const base = os.$context<{ member: PluginMember }>();

const inOrg = (actions: Permission[], change: boolean) =>
  base.middleware(async ({ context: { member }, next }) => {
    if (actions.length && !actions.some((action) => member.can(action))) {
      throw new ORPCError('FORBIDDEN', {
        message: `You need the ${actions.join(' or ')} permission`,
      });
    }

    if (change && !member.canChange()) {
      throw new ORPCError('FORBIDDEN', { message: 'Read-only: this plugin left your plan' });
    }

    const followUps: FollowUp[] = [];
    const result = await withOrg(member.orgId, async (tx) =>
      next({ context: { tx, afterCommit: (work: FollowUp) => followUps.push(work) } }),
    );

    for (const work of followUps) await work();

    return result;
  });

/**
 * A read: the member holds one of `actions` (none: any member); `context.tx` is their
 * organisation's transaction.
 */
export const reads = (...actions: Permission[]) => base.use(inOrg(actions, false));

const withCore = (actions: Permission[], change: boolean) =>
  base.use(async ({ context: { member }, next }) => {
    if (actions.length && !actions.some((action) => member.can(action))) {
      throw new ORPCError('FORBIDDEN', {
        message: `You need the ${actions.join(' or ')} permission`,
      });
    }

    if (change && !member.canChange()) {
      throw new ORPCError('FORBIDDEN', { message: 'Read-only: this plugin left your plan' });
    }

    return next({
      context: {
        inOrg: async <T>(fn: (tx: Tx, afterCommit: (work: FollowUp) => void) => Promise<T>) => {
          const followUps: FollowUp[] = [];
          const result = await withOrg(member.orgId, (tx) =>
            fn(tx, (work) => followUps.push(work)),
          );

          for (const work of followUps) await work();

          return result;
        },
      },
    });
  });

/**
 * A change that calls core first: like `writes`, but no transaction is open
 * while core answers. `context.inOrg(fn)` runs the plugin's own writes in one;
 * `afterCommit` work queued there runs once it commits.
 */
export const callsCore = (...actions: Permission[]) => withCore(actions, true);

/** A read that also asks core: like `callsCore`, and open to read-only organisations. */
export const readsCore = (...actions: Permission[]) => withCore(actions, false);

/**
 * A change: like `reads`, and refused while the organisation is read-only.
 * `context.afterCommit(work)` runs `work` once the transaction has committed.
 */
export const writes = (...actions: Permission[]) => base.use(inOrg(actions, true));
