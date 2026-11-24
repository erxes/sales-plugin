import { readsByPost } from '@erxes/core-contract/common';
import type { PluginMember } from '@erxes/plugin-sdk';
import { checksPermission } from '@erxes/plugin-sdk/openapi';
import { ORPCError, os } from '@orpc/server';
import type { Permission } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';

/** Work that needs the change committed first, such as a call to core. */
export type FollowUp = () => Promise<unknown>;

/** server.ts has verified the session token: `context.member` is the signed-in member. */
export const base = os.$context<{ member: PluginMember }>();

/** Runs `fn` in the organisation's transaction, then the follow-ups it queued once that commits. */
export const runInOrg = async <T>(
  orgId: string,
  fn: (tx: Tx, afterCommit: (work: FollowUp) => void) => Promise<T>,
) => {
  const followUps: FollowUp[] = [];
  const result = await withOrg(orgId, (tx) => fn(tx, (work) => followUps.push(work)));

  // In the order queued: a stage move returns the old receipt before it issues the new one.
  await followUps.reduce<Promise<unknown>>((done, work) => done.then(work), Promise.resolve());

  return result;
};

/** Another plugin reading through `core.fetchPlugin` (accounting), not a member. */
export const isPluginCall = (member: PluginMember) => member.userId.startsWith('plugin:');

/** Refuses a caller without one of `actions`, and a change the caller may not make. */
const allow = (member: PluginMember, actions: Permission[], change: boolean) => {
  // Plugins only read: the owner approved reads, never changes.
  if (change && isPluginCall(member)) {
    throw new ORPCError('FORBIDDEN', { message: 'Other plugins may only read sales' });
  }

  if (!actions.some((action) => member.can(action))) {
    throw new ORPCError('FORBIDDEN', {
      message: `You need the ${actions.join(' or ')} permission`,
    });
  }

  if (change && !member.canChange()) {
    throw new ORPCError('FORBIDDEN', { message: 'Read-only: this plugin left your plan' });
  }
};

/** The API document names `actions` on each route, so the assistant offers it only to who holds one. */
const inOrg = (actions: Permission[], change: boolean) =>
  checksPermission(
    base.middleware(async ({ context: { member }, next }) => {
      allow(member, actions, change);

      return runInOrg(member.orgId, async (tx, afterCommit) =>
        next({ context: { tx, afterCommit } }),
      );
    }),
    actions,
  );

/** At least one permission: a procedure no permission guards is open to every member. */
type Actions = [Permission, ...Permission[]];

/**
 * A read: the member holds one of `actions`; `context.tx` is their organisation's transaction.
 * The API document marks it a read (`readsByPost`), so agents and MCP clients run it without asking.
 */
export const reads = (...actions: Actions) =>
  base.route({ spec: readsByPost }).use(inOrg(actions, false));

const withCore = (actions: Permission[], change: boolean) =>
  checksPermission(
    base.middleware(async ({ context: { member }, next }) => {
      allow(member, actions, change);

      return next({
        context: {
          inOrg: <T>(fn: (tx: Tx, afterCommit: (work: FollowUp) => void) => Promise<T>) =>
            runInOrg(member.orgId, fn),
        },
      });
    }),
    actions,
  );

/**
 * A change that calls core first: like `writes`, but no transaction is open
 * while core answers. `context.inOrg(fn)` runs the plugin's own writes in one;
 * `afterCommit` work queued there runs once it commits.
 */
export const callsCore = (...actions: Actions) => base.use(withCore(actions, true));

/** A read that also asks core: like `callsCore`, open to read-only organisations, and a read. */
export const readsCore = (...actions: Actions) =>
  base.route({ spec: readsByPost }).use(withCore(actions, false));

/**
 * A change: like `reads`, and refused while the organisation is read-only.
 * `context.afterCommit(work)` runs `work` once the transaction has committed.
 */
export const writes = (...actions: Actions) => base.use(inOrg(actions, true));
