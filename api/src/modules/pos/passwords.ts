import { randomBytes, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { arrayContains, eq, inArray, or } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { pos, posPasswords } from '#/db/schema/pos.ts';
import { reads, writes } from '#/orpc.ts';
import { Id } from '#/modules/shared.ts';
import { configChanged } from './client/revision.ts';

// The password a team member signs in to a till with. Only its scrypt hash is kept; the till gets
// the hash with its config and checks a sign-in itself, so it works offline.

const derive = promisify(scrypt);
const KEY_LENGTH = 32;

/** `scrypt$<salt>$<key>`: what the till's own check reads (pos/server/src/auth). */
const hashPassword = async (password: string) => {
  const salt = randomBytes(16);
  const key = await derive(password, salt, KEY_LENGTH);

  if (!(key instanceof Buffer)) throw new Error('scrypt gave no key');

  return `scrypt$${salt.toString('base64url')}$${key.toString('base64url')}`;
};

/** The hashes of the members that have one, by user id. */
export const passwordHashes = async (tx: Tx, userIds: string[]) =>
  new Map(
    userIds.length
      ? (
          await tx
            .select({ userId: posPasswords.userId, passwordHash: posPasswords.passwordHash })
            .from(posPasswords)
            .where(inArray(posPasswords.userId, userIds))
        ).map((row) => [row.userId, row.passwordHash])
      : [],
  );

const view = permission('pos.view');
const manage = permission('pos.manage');

/** The POSes the member works as a cashier or admin: their tills get the member's hash. */
const tillsOf = (userId: string) =>
  or(arrayContains(pos.cashierIds, [userId]), arrayContains(pos.adminIds, [userId]));

/** Which of these members have a till password. */
const list = reads(view)
  .route({
    summary: 'List which of the given team members have a till password, and when it was set',
  })
  .input(z.object({ userIds: z.array(Id).max(500) }))
  .output(z.array(z.object({ userId: z.string(), updatedAt: z.date() })))
  .handler(({ input, context: { tx } }) =>
    input.userIds.length
      ? tx
          .select({ userId: posPasswords.userId, updatedAt: posPasswords.updatedAt })
          .from(posPasswords)
          .where(inArray(posPasswords.userId, input.userIds))
      : [],
  );

/** Sets a member's till password; the tills they work at pull it within a minute. */
const set = writes(manage)
  .route({
    summary: "Set a team member's till password; the tills they work at pull it within a minute",
  })
  .input(z.object({ userId: Id, password: z.string().min(8).max(200) }))
  .output(z.object({ userId: z.string() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const passwordHash = await hashPassword(input.password);

    await tx
      .insert(posPasswords)
      .values({ orgId: member.orgId, userId: input.userId, passwordHash })
      .onConflictDoUpdate({
        target: [posPasswords.orgId, posPasswords.userId],
        set: { passwordHash },
      });
    await configChanged(tx, tillsOf(input.userId));

    return { userId: input.userId };
  });

/** Removes a member's till password: they can't sign in to a till until one is set again. */
const remove = writes(manage)
  .route({ summary: "Remove a team member's till password so they can't sign in to a till" })
  .input(z.object({ userId: Id }))
  .output(z.object({ userId: z.string() }))
  .handler(async ({ input, context: { tx } }) => {
    await tx.delete(posPasswords).where(eq(posPasswords.userId, input.userId));
    await configChanged(tx, tillsOf(input.userId));

    return { userId: input.userId };
  });

export const posPasswordProcedures = { list, set, remove };
