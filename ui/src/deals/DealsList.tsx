import { useInfiniteQuery } from '@tanstack/react-query';
import { Skeleton, Table } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { MemberAvatars } from '../components/MemberAvatar.tsx';
import { usePriorityLabels } from '../components/pickers.tsx';
import { ErrorState } from '../components/States.tsx';
import { useDates, useMoney } from '../lib/format.ts';
import { useMembers } from '../lib/people.ts';
import type { Deal, Stage } from '../lib/types.ts';
import { noCursor, useLoadMore } from '../lib/useLoadMore.ts';
import { orpc } from '../orpc.ts';
import type { useDealFilters } from './useDealFilters.ts';

const PAGE = 50;

const Row = ({
  deal,
  stageName,
  onOpen,
}: {
  deal: Deal;
  stageName: string;
  onOpen: (id: string) => void;
}) => {
  const priorities = usePriorityLabels();
  const members = useMembers(deal.assignedUserIds);
  const money = useMoney();
  const dates = useDates();

  return (
    <Table.Row className="cursor-pointer" onClick={() => onOpen(deal.id)}>
      <Table.Cell>
        <button type="button" className="text-left font-medium" onClick={() => onOpen(deal.id)}>
          {deal.number && <span className="mr-1.5 text-muted-foreground">{deal.number}</span>}
          {deal.name}
        </button>
      </Table.Cell>
      <Table.Cell>{stageName}</Table.Cell>
      <Table.Cell className="text-right">
        <span className="tabular-nums">{money(deal.totalAmount, deal.currency)}</span>
      </Table.Cell>
      <Table.Cell>
        <MemberAvatars members={deal.assignedUserIds.flatMap((id) => members.get(id) ?? [])} />
      </Table.Cell>
      <Table.Cell>{deal.priority ? priorities[deal.priority] : ''}</Table.Cell>
      <Table.Cell>{dates.date(deal.closeDate)}</Table.Cell>
    </Table.Row>
  );
};

/** A pipeline's deals as a table, newest first. */
export const DealsList = ({
  pipelineId,
  stages,
  filters,
  onOpen,
}: {
  pipelineId: string;
  stages: Pick<Stage, 'id' | 'name'>[];
  filters: ReturnType<typeof useDealFilters>['filters'];
  onOpen: (id: string) => void;
}) => {
  const { t } = useTranslation('sales');

  const query = useInfiniteQuery(
    orpc.deals.list.infiniteOptions({
      input: (cursor) => ({ ...filters, pipelineId, limit: PAGE, cursor }),
      initialPageParam: noCursor(),
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const sentinel = useLoadMore(query);
  const stageName = new Map(stages.map((stage) => [stage.id, stage.name]));

  if (query.error) return <ErrorState error={query.error} retry={() => void query.refetch()} />;

  return (
    <div className="styled-scroll min-h-0 flex-1 overflow-auto p-3">
      <Table>
        <Table.Header>
          <Table.Row>
            <Table.Head>{t('deal', 'Deal')}</Table.Head>
            <Table.Head>{t('stage', 'Stage')}</Table.Head>
            <Table.Head className="text-right">{t('amount', 'Amount')}</Table.Head>
            <Table.Head>{t('assignees', 'Assignees')}</Table.Head>
            <Table.Head>{t('priority', 'Priority')}</Table.Head>
            <Table.Head>{t('close-date', 'Close date')}</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {query.data?.pages
            .flatMap((page) => page.items)
            .map((deal) => (
              <Row
                key={deal.id}
                deal={deal}
                stageName={stageName.get(deal.stageId) ?? ''}
                onOpen={onOpen}
              />
            ))}
        </Table.Body>
      </Table>
      {(query.isPending || query.isFetchingNextPage) && <Skeleton className="mt-2 h-8" />}
      {query.data?.pages[0]?.items.length === 0 && (
        <p className="p-6 text-center text-sm text-muted-foreground">{t('no-deals', 'No deals')}</p>
      )}
      <div ref={sentinel} className="h-px" />
    </div>
  );
};
