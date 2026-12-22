import { useMutation } from '@tanstack/react-query';
import { pluginJson, type TRecordExtensionContacts, useDraftExtensions } from 'erxes-ui';
import { z } from 'zod';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { client, orpc } from '~/orpc.ts';
import { DEAL_TYPE } from './dealRecord.ts';

/**
 * Creates the deal, then saves other plugins' sections on it (`recordExtensions`), so the panel
 * shows the deal with them; Save stays busy until both are done.
 */
export const useCreateDeal = (
  defaults: Record<string, unknown>,
  contacts: TRecordExtensionContacts,
  conversationId?: string,
) => {
  const extensions = useDraftExtensions(DEAL_TYPE, defaults, contacts);

  const create = useMutation({
    ...orpc.deals.create.mutationOptions(
      useMutationHandlers([orpc.deals.key(), orpc.stages.key()]),
    ),
    mutationFn: async (input: Parameters<typeof client.deals.create>[0]) => {
      const source = conversationId
        ? await pluginJson(
            'frontline',
            'v1/conversations/dealSource',
            z.object({ conversationProof: z.string() }),
            { method: 'POST', json: { id: conversationId } },
          )
        : {};

      const deal = await client.deals.create({ ...input, ...source });

      await extensions.save(deal.id);

      return deal;
    },
  });

  return { create, sections: extensions.sections };
};
