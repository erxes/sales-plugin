import { useInfiniteQuery } from '@tanstack/react-query';
import type { RecordTableColumnDef } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Contact } from '~/components/Contact.tsx';
import { column, CursorTable, NameCell, TextCell } from '~/components/CursorTable.tsx';
import { MemberAvatars } from '~/components/MemberAvatar.tsx';
import { usePriorityLabels } from '~/components/pickers.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates, useMoney } from '~/lib/format.ts';
import { useMembers } from '~/lib/people.ts';
import type { Deal, Stage } from '~/lib/types.ts';
import { noCursor } from '~/lib/useLoadMore.ts';
import { orpc } from '~/orpc.ts';
import type { DealFilters } from './useDealFilters.ts';

const PAGE = 50;

const Assignees = ({ deal }: { deal: Deal }) => {
  const members = useMembers(deal.assignedUserIds);

  return (
    <span className="flex h-8 items-center px-2">
      <MemberAvatars members={deal.assignedUserIds.flatMap((id) => members.get(id) ?? [])} />
    </span>
  );
};

/** A customer or company in a cell: a chip that opens it in core's panel. */
const ContactCell = ({ type, id }: { type: 'customer' | 'company'; id: string | null }) => (
  <span className="flex h-8 min-w-0 items-center px-2">
    {id && <Contact type={type} id={id} />}
  </span>
);

const Amount = ({ deal }: { deal: Deal }) => (
  <TextCell align="end">{useMoney()(deal.totalAmount, deal.currency)}</TextCell>
);

const CloseDate = ({ deal }: { deal: Deal }) => (
  <TextCell>{useDates().date(deal.closeDate)}</TextCell>
);

const useColumns = (
  stages: Pick<Stage, 'id' | 'name'>[],
  onOpen: (id: string) => void,
): RecordTableColumnDef<Deal>[] => {
  const { t } = useTranslation('sales');
  const priorities = usePriorityLabels();
  const stageName = new Map(stages.map((stage) => [stage.id, stage.name]));

  return [
    column<Deal>('name', t('deal', 'Deal'), FIELD_ICONS.name, 280, (deal) => (
      <NameCell onOpen={() => onOpen(deal.id)}>
        {deal.number && <span className="text-muted-foreground">{deal.number}</span>}
        {deal.name}
      </NameCell>
    )),
    column<Deal>('stage', t('stage', 'Stage'), FIELD_ICONS.stage, 160, (deal) => (
      <TextCell>{stageName.get(deal.stageId)}</TextCell>
    )),
    column<Deal>('amount', t('amount', 'Amount'), FIELD_ICONS.amount, 140, (deal) => (
      <Amount deal={deal} />
    )),
    column<Deal>('customer', t('customer', 'Customer'), FIELD_ICONS.customer, 180, (deal) => (
      <ContactCell type="customer" id={deal.customerId} />
    )),
    column<Deal>('company', t('company', 'Company'), FIELD_ICONS.company, 180, (deal) => (
      <ContactCell type="company" id={deal.companyId} />
    )),
    column<Deal>('assignees', t('assignees', 'Assignees'), FIELD_ICONS.assignees, 140, (deal) => (
      <Assignees deal={deal} />
    )),
    column<Deal>('priority', t('priority', 'Priority'), FIELD_ICONS.priority, 120, (deal) => (
      <TextCell>{deal.priority ? priorities[deal.priority] : ''}</TextCell>
    )),
    column<Deal>('closeDate', t('close-date', 'Close date'), FIELD_ICONS.closeDate, 140, (deal) => (
      <CloseDate deal={deal} />
    )),
  ];
};

/** A pipeline's deals as a table, newest first, a page at a time as it scrolls. */
export const DealsList = ({
  pipelineId,
  stages,
  filters,
  filtered,
  empty,
  onOpen,
}: {
  pipelineId: string;
  stages: Pick<Stage, 'id' | 'name'>[];
  filters: DealFilters;
  filtered: boolean;
  empty: ReactNode;
  onOpen: (id: string) => void;
}) => {
  const query = useInfiniteQuery(
    orpc.deals.list.infiniteOptions({
      input: (cursor) => ({ ...filters, pipelineId, limit: PAGE, cursor }),
      initialPageParam: noCursor(),
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  return (
    <CursorTable
      tableId="sales_deals"
      columns={useColumns(stages, onOpen)}
      rows={query.data?.pages.flatMap((page) => page.items) ?? []}
      loading={query.isPending}
      error={query.error}
      retry={() => void query.refetch()}
      hasNextPage={query.hasNextPage}
      fetchNextPage={() => void query.fetchNextPage()}
      filtered={filtered}
      empty={empty}
    />
  );
};
