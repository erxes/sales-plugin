import type { PluginMember } from '@erxes/plugin-sdk';
import { ALL_PERMISSIONS } from '#/core.ts';

/**
 * Sales acting for a member on its own, as an automation or a POS push does: every sales
 * permission, so the deal it makes is as the settings say, whoever `userId` is.
 */
export const actingMember = ({
  orgId,
  userId,
  role,
}: {
  orgId: string;
  userId: string;
  role: 'automation' | 'pos';
}): PluginMember => ({
  orgId,
  userId,
  role,
  permissions: ALL_PERMISSIONS,
  can: () => true,
  tier: null,
  access: 'full',
  canChange: () => true,
  saas: false,
  bundles: [],
});
