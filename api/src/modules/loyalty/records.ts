import type { PluginMember } from '@erxes/plugin-sdk';
import { asc, eq, isNull } from 'drizzle-orm';
import { permission } from '#/core.ts';
import { loyaltyWallets } from '#/db/schema/loyalty.ts';
import { LOYALTY_RECORD_TYPES } from '#/loyalty-manifest.ts';
import { runInOrg } from '#/orpc.ts';

/**
 * The choices of the loyalty actions' wallet and tier inputs: active wallets, or a wallet's
 * (`parent`) tiers lowest first. With no `parent`, every tier as "Wallet · Tier", for conditions.
 */
export const loyaltyRecords = (
  member: PluginMember,
  type: (typeof LOYALTY_RECORD_TYPES)[keyof typeof LOYALTY_RECORD_TYPES],
  parent: string,
) =>
  member.can(permission('loyalty.view')) || member.can(permission('loyalty_wallet.manage'))
    ? runInOrg(member.orgId, async (tx) => {
        const wallets = await tx
          .select({ id: loyaltyWallets.id, name: loyaltyWallets.name, tiers: loyaltyWallets.tiers })
          .from(loyaltyWallets)
          .where(
            parent && type === LOYALTY_RECORD_TYPES.tier
              ? eq(loyaltyWallets.id, parent)
              : isNull(loyaltyWallets.archivedAt),
          )
          .orderBy(asc(loyaltyWallets.createdAt));

        if (type === LOYALTY_RECORD_TYPES.wallet) {
          return wallets.map((wallet) => ({ value: wallet.id, label: wallet.name }));
        }

        return wallets.flatMap((wallet) =>
          wallet.tiers
            .filter((tier) => !tier.deprecated)
            .map((tier) => ({
              value: tier.key,
              label: parent ? tier.name : `${wallet.name} · ${tier.name}`,
            })),
        );
      })
    : Promise.resolve([]);
