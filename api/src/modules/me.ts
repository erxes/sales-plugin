import { z } from 'zod';
import { base } from '#/orpc.ts';

/**
 * The signed-in member: what the UI may offer. The procedures still check
 * every permission; this only hides what they would refuse.
 */
export const me = base
  .route({ summary: 'Get your user id, your sales permissions and whether you may make changes' })
  .output(
    z.object({ userId: z.string(), permissions: z.array(z.string()), canChange: z.boolean() }),
  )
  .handler(({ context: { member } }) => ({
    userId: member.userId,
    permissions: member.permissions.filter((action) => action.startsWith('sales.')),
    canChange: member.canChange(),
  }));
