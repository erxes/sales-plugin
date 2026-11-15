import { useQuery } from '@tanstack/react-query';
import type { TRecordContacts } from 'erxes-ui';
import { client, orpc, PLUGIN } from '~/orpc.ts';

/** A deal in core's side panel: `useOpenRecord().open({ contentType: DEAL_TYPE, contentId })`. */
export const DEAL_TYPE = `${PLUGIN}:deal`;

/** The deal's timeline in core: the manifest's `timelines` type, for the Activity tab. */
export const DEAL_TIMELINE = `${PLUGIN}.deal`;

/** The deal on its own page, where its panel's expand button leads. */
export const dealPath = (id: string) => `/${PLUGIN}/deal/${encodeURIComponent(id)}`;

/** The deal a panel shows; its slots and tabs share this one query. */
export const useDeal = (id: string) => useQuery(orpc.deals.get.queryOptions({ input: { id } }));

/**
 * The deal's customer and company, for the relation tabs other plugins add to it. Under the
 * deal's own key, so a change to the deal refetches them.
 */
export const dealContacts = (id: string) => ({
  queryKey: [...orpc.deals.get.queryKey({ input: { id } }), 'contacts'],
  queryFn: async ({ signal }: { signal: AbortSignal }): Promise<TRecordContacts> => {
    const deal = await client.deals.get({ id }, { signal });

    return {
      customerIds: deal.customerId ? [deal.customerId] : [],
      companyIds: deal.companyId ? [deal.companyId] : [],
    };
  },
});
