import { core } from '#/core.ts';
import { logger } from '#/logger.ts';

interface Settings {
  cashierIds: string[];
  adminIds: string[];
}

/**
 * The POS's cashiers and admins that have a till password, with what the till shows of them.
 * One core can't tell is left out: they can't sign in until it can.
 */
export const tillUsers = async (
  orgId: string,
  { cashierIds, adminIds }: Settings,
  hashes: Map<string, string>,
) => {
  const admins = new Set(adminIds);
  const ids = [...new Set([...cashierIds, ...adminIds])].filter((id) => hashes.has(id));
  const client = core.forOrg(orgId);

  const users = await Promise.all(
    ids.map((id) =>
      client.users
        .get({ id })
        .then((user) => ({
          id,
          email: user.email,
          fullName: user.fullName ?? null,
          firstName: user.firstName ?? null,
          lastName: user.lastName ?? null,
          isAdmin: admins.has(id),
          passwordHash: hashes.get(id) ?? '',
        }))
        .catch((error: unknown) => {
          logger.warn({ err: error, orgId, userId: id }, 'a till user is unknown to core');

          return null;
        }),
    ),
  );

  return users.filter((user) => user !== null);
};
