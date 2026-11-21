import type { DeliveredEvent } from '@erxes/plugin-sdk';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ACCOUNTING_RESPONDED } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { deals } from '#/db/schema/deals.ts';
import { posOrders } from '#/db/schema/pos.ts';

/**
 * What accounting answered when it posted a deal or POS order to its ledger: `success`, or why
 * it could not. 3.x accounting wrote it here itself; now it publishes it and sales keeps it.
 */
const Response = z.discriminatedUnion('contentType', [
  z.object({
    contentType: z.literal('deal'),
    contentId: z.string().min(1),
    /** The deal property its settings name for the answer. */
    responseFieldId: z.string().trim().min(1).max(100),
    message: z.string(),
  }),
  z.object({
    contentType: z.literal('pos_order'),
    contentId: z.string().min(1),
    message: z.string(),
  }),
]);

/**
 * Keeps accounting's answer on the deal (in the property it names) or on the POS order, as 3.x
 * accounting's `setDealAccountingResponse` and `setOrderAccountingResponse` did. The latest
 * answer wins; running it again writes the same.
 */
export const keepAccountingResponse = async (event: DeliveredEvent) => {
  if (event.type !== ACCOUNTING_RESPONDED || event.data.source !== 'accounting') return;

  const response = Response.parse(event.data.payload);

  await withOrg(event.organizationId, async (tx) => {
    if (response.contentType === 'deal') {
      await tx
        .update(deals)
        .set({
          properties: sql`${deals.properties} || jsonb_build_object(${response.responseFieldId}::text, ${response.message}::text)`,
        })
        .where(eq(deals.id, response.contentId));

      return;
    }

    await tx
      .update(posOrders)
      .set({ accountingResponse: response.message })
      .where(eq(posOrders.id, response.contentId));
  });
};
