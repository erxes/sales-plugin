import { useQuery } from '@tanstack/react-query';
import type { TRecordContacts } from 'erxes-ui';
import { client, orpc, PLUGIN } from '~/orpc.ts';

/** A POS order in core's side panel. */
export const POS_ORDER_TYPE = `${PLUGIN}:pos_order`;

/** A POS cover (a shift's cash-up) in core's side panel. */
export const POS_COVER_TYPE = `${PLUGIN}:pos_cover`;

/** Their timelines in core: the manifest's `timelines` types, for the Activity tab. */
export const POS_ORDER_TIMELINE = `${PLUGIN}.pos_order`;

export const POS_COVER_TIMELINE = `${PLUGIN}.pos_cover`;

/** Each on its own page, where its panel's expand button leads. */
export const orderPath = (id: string) => `/${PLUGIN}/pos/order/${encodeURIComponent(id)}`;

export const coverPath = (id: string) => `/${PLUGIN}/pos/cover/${encodeURIComponent(id)}`;

/** The order a panel shows; its slots share this one query. */
export const useOrder = (id: string) =>
  useQuery(orpc.posOrders.get.queryOptions({ input: { id } }));

export const useCover = (id: string) =>
  useQuery(orpc.posCovers.get.queryOptions({ input: { id } }));

/** The order's buyer, when a customer or company, for other plugins' relation tabs. */
export const orderContacts = (id: string) => ({
  queryKey: [...orpc.posOrders.get.queryKey({ input: { id } }), 'contacts'],
  queryFn: async ({ signal }: { signal: AbortSignal }): Promise<TRecordContacts> => {
    const { buyerType, buyerId } = await client.posOrders.get({ id }, { signal });

    return {
      customerIds: buyerType === 'customer' && buyerId ? [buyerId] : [],
      companyIds: buyerType === 'company' && buyerId ? [buyerId] : [],
    };
  },
});
