import {
  IconArchive,
  IconCopy,
  IconDots,
  IconEye,
  IconEyeOff,
  IconTrash,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, DropdownMenu, Input, Sheet, Textarea, useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorState, Loading } from '../../components/States.tsx';
import { useMe } from '../../lib/me.ts';
import type { DealDetail, PipelineDetail } from '../../lib/types.ts';
import { useDebounced } from '../../lib/useDebounced.ts';
import { orpc } from '../../orpc.ts';
import { Checklists } from './Checklists.tsx';
import { DealLines } from './DealLines.tsx';
import { DealProperties } from './DealProperties.tsx';
import { DealReceipts } from './DealReceipts.tsx';
import { PrintSlips } from './Slips.tsx';
import { useDealMutations } from './useDealMutations.ts';

const Actions = ({
  deal,
  mutations,
  onCopied,
}: {
  deal: DealDetail;
  mutations: ReturnType<typeof useDealMutations>;
  onCopied: (id: string) => void;
}) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const { confirm } = useConfirm();
  const watching = Boolean(me.userId && deal.watcherIds.includes(me.userId));
  const archived = Boolean(deal.archivedAt);

  return (
    <DropdownMenu>
      <DropdownMenu.Trigger
        render={
          <Button variant="ghost" size="icon" aria-label={t('deal-actions', 'Deal actions')} />
        }
      >
        <IconDots className="size-4" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end">
        <DropdownMenu.Item
          onClick={() => mutations.watch.mutate({ id: deal.id, watching: !watching })}
        >
          {watching ? <IconEyeOff /> : <IconEye />}
          {watching ? t('unwatch', 'Stop watching') : t('watch', 'Watch')}
        </DropdownMenu.Item>
        {me.can('deal.manage') && (
          <DropdownMenu.Item
            onClick={() =>
              mutations.copy.mutate({ id: deal.id }, { onSuccess: (copy) => onCopied(copy.id) })
            }
          >
            <IconCopy />
            {t('copy', 'Copy')}
          </DropdownMenu.Item>
        )}
        {me.can('deal.archive') && (
          <DropdownMenu.Item
            onClick={() =>
              (archived ? mutations.restore : mutations.archive).mutate({ id: deal.id })
            }
          >
            <IconArchive />
            {archived ? t('restore', 'Restore') : t('archive', 'Archive')}
          </DropdownMenu.Item>
        )}
        {me.can('deal.remove') && (
          <DropdownMenu.Item
            variant="destructive"
            onClick={() =>
              void confirm({
                message: t('remove-deal-confirm', 'Delete {{name}}? This cannot be undone.', {
                  name: deal.name,
                }),
              }).then(() => mutations.remove.mutate({ id: deal.id }))
            }
          >
            <IconTrash />
            {t('delete', 'Delete')}
          </DropdownMenu.Item>
        )}
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};

const Body = ({
  deal,
  pipeline,
  onOpen,
  onClose,
}: {
  deal: DealDetail;
  pipeline: PipelineDetail;
  onOpen: (id: string) => void;
  onClose: () => void;
}) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const mutations = useDealMutations(onClose);
  const disabled = !me.can('deal.manage');

  const saveDescription = useDebounced((description: string) =>
    mutations.update.mutate({ id: deal.id, description }),
  );

  return (
    <>
      <Sheet.Header>
        <Sheet.Title>
          <span className="flex items-center gap-2">
            {deal.number && <span className="shrink-0 text-muted-foreground">{deal.number}</span>}
            <Input
              key={deal.name}
              aria-label={t('name', 'Name')}
              defaultValue={deal.name}
              disabled={disabled}
              variant="flush"
              text="title"
              className="h-8"
              onBlur={(event) => {
                const name = event.target.value.trim();

                if (name && name !== deal.name) mutations.update.mutate({ id: deal.id, name });
              }}
            />
          </span>
        </Sheet.Title>
        <Sheet.Description className="sr-only">{deal.stageName}</Sheet.Description>
        <PrintSlips deal={deal} />
        <Actions deal={deal} mutations={mutations} onCopied={onOpen} />
        <Sheet.Close />
      </Sheet.Header>
      <Sheet.Content className="min-h-0 overflow-y-auto">
        <div className="flex flex-col gap-6">
          <DealProperties
            deal={deal}
            pipeline={pipeline}
            mutations={mutations}
            disabled={disabled}
          />
          <Textarea
            aria-label={t('description', 'Description')}
            placeholder={t('add-description', 'Add a description')}
            defaultValue={deal.description}
            disabled={disabled}
            rows={4}
            onChange={(event) => saveDescription(event.target.value)}
          />
          <DealLines deal={deal} disabled={disabled} />
          <Checklists dealId={deal.id} disabled={disabled} />
          <DealReceipts dealId={deal.id} />
        </div>
      </Sheet.Content>
    </>
  );
};

/** The deal opened from the board (`?deal=<id>`), edited in place. */
export const DealSheet = ({
  id,
  pipeline,
  onOpen,
  onClose,
}: {
  id: string;
  pipeline: PipelineDetail;
  onOpen: (id: string) => void;
  onClose: () => void;
}) => {
  const deal = useQuery(orpc.deals.get.queryOptions({ input: { id } }));

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <Sheet.View size="xl">
        {deal.error && <ErrorState error={deal.error} retry={() => void deal.refetch()} />}
        {deal.isPending && <Loading />}
        {deal.data && (
          <Body deal={deal.data} pipeline={pipeline} onOpen={onOpen} onClose={onClose} />
        )}
      </Sheet.View>
    </Sheet>
  );
};
