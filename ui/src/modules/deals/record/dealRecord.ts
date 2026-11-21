import { useQuery } from '@tanstack/react-query';
import type { TRecordContacts } from 'erxes-ui';
import type { DealDetail, PipelineDetail } from '~/lib/types.ts';
import { client, orpc, PLUGIN } from '~/orpc.ts';

/** A deal in core's side panel: `useOpenRecord().open({ contentType: DEAL_TYPE, contentId })`. */
export const DEAL_TYPE = `${PLUGIN}:deal`;

/** The deal's timeline in core: the manifest's `timelines` type, for the Activity tab. */
export const DEAL_TIMELINE = `${PLUGIN}.deal`;

/** The deal's Checklists tab, which the count over its tabs opens. */
export const CHECKLISTS_TAB = 'checklists';

/** The deal on its own page, where its panel's expand button leads. */
export const dealPath = (id: string) => `/${PLUGIN}/deal/${encodeURIComponent(id)}`;

/** The deal a panel shows; its slots and tabs share this one query. */
export const useDeal = (id: string) => useQuery(orpc.deals.get.queryOptions({ input: { id } }));

/** The deal's pipeline with its stages and labels, asked once the deal is known. */
export const useDealPipeline = (deal: DealDetail | undefined) =>
  useQuery({
    ...orpc.pipelines.get.queryOptions({ input: { id: deal?.pipelineId ?? '' } }),
    enabled: Boolean(deal),
  });

/** The pipeline's stages a deal shows: an archived one only while the deal is in it. */
export const stagesFor = (pipeline: PipelineDetail, deal: DealDetail) =>
  pipeline.stages.filter((stage) => !stage.archivedAt || stage.id === deal.stageId);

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
