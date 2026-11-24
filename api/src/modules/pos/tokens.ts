import { createHash, randomBytes } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import { posTokens } from '#/db/schema/pos.ts';

// A POS client signs its requests with its POS's token, `pos_<organisation>.<secret>`. The
// organisation comes from the token, so the lookup runs inside it under row-level security.
// Only the token's hash is kept, so a leaked database opens no till; a new token replaces the old.

const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');

/** Gives the POS a new token and returns it; the previous one stops working. */
export const issueToken = async (tx: Tx, orgId: string, posId: string) => {
  const token = `pos_${orgId}.${randomBytes(32).toString('base64url')}`;

  await tx.delete(posTokens).where(and(eq(posTokens.posOrgId, orgId), eq(posTokens.posId, posId)));
  await tx.insert(posTokens).values({ tokenHash: hashOf(token), posOrgId: orgId, posId });

  return token;
};

/** The organisation and POS a token opens, or null. */
export const posOfToken = async (token: string) => {
  const orgId = /^pos_([^.]+)\./.exec(token)?.[1];

  if (!orgId) return null;

  const [row] = await withOrg(orgId, (tx) =>
    tx
      .select({ orgId: posTokens.posOrgId, posId: posTokens.posId })
      .from(posTokens)
      .where(eq(posTokens.tokenHash, hashOf(token))),
  );

  return row ?? null;
};
