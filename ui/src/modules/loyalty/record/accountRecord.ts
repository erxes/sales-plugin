import { useQuery } from '@tanstack/react-query';
import type { TRecordContacts } from 'erxes-ui';
import { client, orpc, PLUGIN } from '~/orpc.ts';

/** A loyalty account in core's side panel. */
export const LOYALTY_ACCOUNT_TYPE = `${PLUGIN}:loyalty_account`;

/** Its timeline in core: the manifest's `timelines` type, for the Activity tab. */
export const LOYALTY_ACCOUNT_TIMELINE = `${PLUGIN}.loyalty_account`;

/** The account on its own page, where its panel's expand button leads. */
export const accountPath = (id: string) => `/${PLUGIN}/loyalty/account/${encodeURIComponent(id)}`;

/** The account a panel shows; its slots share this one query. */
export const useAccount = (id: string) =>
  useQuery(orpc.loyaltyAccounts.get.queryOptions({ input: { id } }));

/** Every wallet, for names and tiers; few, so one query serves every view. */
export const useWallets = () => useQuery(orpc.loyaltyWallets.list.queryOptions({ input: {} }));

/** The account's owner, when a customer or company, for other plugins' relation tabs. */
export const accountContacts = (id: string) => ({
  queryKey: [...orpc.loyaltyAccounts.get.queryKey({ input: { id } }), 'contacts'],
  queryFn: async ({ signal }: { signal: AbortSignal }): Promise<TRecordContacts> => {
    const { ownerType, ownerId } = await client.loyaltyAccounts.get({ id }, { signal });

    return {
      customerIds: ownerType === 'customer' ? [ownerId] : [],
      companyIds: ownerType === 'company' ? [ownerId] : [],
    };
  },
});
