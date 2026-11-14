import { base } from '#/orpc.ts';

/**
 * The signed-in member: what the UI may offer. The procedures still check
 * every permission; this only hides what they would refuse.
 */
export const me = base.handler(({ context: { member } }) => ({
  userId: member.userId,
  permissions: member.permissions.filter((action) => action.startsWith('sales.')),
  canChange: member.canChange(),
}));
