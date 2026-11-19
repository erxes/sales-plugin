import { IconPlus } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Combobox, Command, Popover, toast } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { orpc } from '~/orpc.ts';

/**
 * "Generate codes": pick an active campaign and it makes the codes its code rule says. A pick,
 * not a form: the campaign's settings hold how many codes and what they look like.
 */
export const GenerateCodes = () => {
  const { t } = useTranslation('sales');
  const [open, setOpen] = useState(false);

  const campaigns = useQuery({
    ...orpc.couponCampaigns.list.queryOptions({ input: { status: 'active', limit: 100 } }),
    enabled: open,
  });

  const handlers = useMutationHandlers([orpc.coupons.key()], () => setOpen(false));

  const generate = useMutation(
    orpc.coupons.generate.mutationOptions({
      ...handlers,
      onSuccess: async (result) => {
        await handlers.onSuccess();
        toast({
          title: t('codes-generated', '{{count}} codes made', {
            count: result.created,
            defaultValue_one: '{{count}} code made',
          }),
        });
      },
    }),
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        render={
          <Button disabled={generate.isPending}>
            <IconPlus />
            {t('generate-codes', 'Generate codes')}
          </Button>
        }
      />
      <Combobox.Content align="end" aria-label={t('pick-campaign', 'Pick a campaign')}>
        <Command>
          <Command.Input placeholder={t('search-campaigns', 'Search campaigns')} />
          <Command.List>
            <Command.Empty>
              {campaigns.isPending
                ? t('loading', 'Loading…')
                : t('no-active-campaigns', 'No active campaigns')}
            </Command.Empty>
            {campaigns.data?.items.map((campaign) => (
              <Command.Item
                key={campaign.id}
                value={campaign.title}
                onSelect={() => generate.mutate({ campaignId: campaign.id })}
              >
                <span className="flex-1 truncate">{campaign.title}</span>
                <span className="text-xs text-muted-foreground">
                  {campaign.codeRule.staticCode ??
                    t('codes-count', '{{count}} codes', {
                      count: campaign.codeRule.size,
                      defaultValue_one: '{{count}} code',
                    })}
                </span>
              </Command.Item>
            ))}
          </Command.List>
        </Command>
      </Combobox.Content>
    </Popover>
  );
};
