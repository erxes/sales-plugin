import type { PluginMember } from '@erxes/plugin-sdk';
import {
  type AnyProcedure,
  call,
  isProcedure,
  ORPCError,
  resolveContractProcedures,
} from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { ALL_PERMISSIONS } from '#/core.ts';
import { router } from '#/router.ts';

// Every procedure, found by walking the router, so a new one is covered the day it lands.
const procedures: [string, AnyProcedure][] = [];

await resolveContractProcedures({ router, path: [] }, ({ contract, path }) => {
  if (isProcedure(contract)) procedures.push([path.join('.'), contract]);
});

/** `me` tells the UI what the member may do, so every member may ask. */
const OPEN = new Set(['me']);

const memberWithout: PluginMember = {
  userId: 'user-a',
  orgId: 'org-access',
  role: 'member',
  permissions: [],
  can: () => false,
  tier: 'pro',
  access: 'full',
  canChange: () => true,
  saas: false,
  bundles: [],
};

describe('every procedure', () => {
  it('is found in the router', () => {
    expect(procedures.length).toBeGreaterThan(100);
  });

  // The permission check runs before input validation, so any input reaches it.
  it.each(procedures.filter(([path]) => !OPEN.has(path)))(
    '%s refuses a member without its permission',
    async (_path, procedure) => {
      await expect(
        call(procedure, {}, { context: { member: memberWithout } }),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    },
  );

  it('leaves open only what the UI needs to know first', async () => {
    const open = procedures.filter(([path]) => OPEN.has(path));

    expect(open.map(([path]) => path)).toEqual([...OPEN]);
    await expect(
      call(open[0]?.[1] ?? router.me, {}, { context: { member: memberWithout } }),
    ).resolves.toMatchObject({ permissions: [] });
  });
});

const owner: PluginMember = {
  ...memberWithout,
  permissions: ALL_PERMISSIONS,
  can: () => true,
};

/** Why the procedure refused the caller, or null when it let them in. */
const refusal = async (procedure: AnyProcedure, member: PluginMember) => {
  try {
    await call(procedure, {}, { context: { member } });

    return null;
  } catch (error) {
    return error instanceof ORPCError && error.code === 'FORBIDDEN' ? error.message : null;
  }
};

const refusedTo = async (member: PluginMember) =>
  (
    await Promise.all(
      procedures.map(
        async ([path, procedure]) => [path, await refusal(procedure, member)] as const,
      ),
    )
  ).filter(([, message]) => message !== null);

describe('every change', () => {
  it('refuses a read-only organisation and other plugins; a read refuses neither', async () => {
    const readOnly = await refusedTo({ ...owner, canChange: () => false });
    const plugin = await refusedTo({ ...owner, userId: 'plugin:accounting' });
    const changes = readOnly.map(([path]) => path);

    expect(readOnly.every(([, message]) => message?.startsWith('Read-only'))).toBe(true);
    expect(plugin.every(([, message]) => message === 'Other plugins may only read sales')).toBe(
      true,
    );
    expect(plugin.map(([path]) => path)).toEqual(changes);
    expect(changes).toEqual(expect.arrayContaining(['deals.create', 'deals.move', 'pos.create']));
    expect(changes).not.toContain('deals.list');
    expect(changes).not.toContain('posOrders.get');
  });
});
