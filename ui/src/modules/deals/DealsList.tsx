import { useInfiniteQuery } from '@tanstack/react-query';
import { RecordTableInlineCell, type RecordTableColumnDef, useMoney } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StageDot } from '~/components/StageDot.tsx';
import { Contact } from '~/components/Contact.tsx';
import {
  column,
  CursorTable,
  leadingColumns,
  RecordCell,
  TextCell,
} from '~/components/CursorTable.tsx';
import { MemberAvatars } from '~/components/MemberAvatar.tsx';
import { usePriorityLabels } from '~/components/pickers.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates } from '~/lib/format.ts';
import { useMembers } from '~/lib/people.ts';
import type { Deal, DealListInput, Stage } from '~/lib/types.ts';
import { noCursor } from '~/lib/useLoadMore.ts';
import { orpc } from '~/orpc.ts';
import { DealsCommandBar } from './DealsCommandBar.tsx';
import { DEAL_TYPE } from './record/dealRecord.ts';

const PAGE = 50;

const Assignees = ({ deal }: { deal: Deal }) => {
  const members = useMembers(deal.assignedUserIds);

  return (
    <RecordTableInlineCell>
      <MemberAvatars members={deal.assignedUserIds.flatMap((id) => members.get(id) ?? [])} />
    </RecordTableInlineCell>
  );
};

/** A customer or company in a cell: a chip that opens it in core's panel. */
const ContactCell = ({ type, id }: { type: 'customer' | 'company'; id: string | null }) => (
  <RecordTableInlineCell>{id && <Contact type={type} id={id} />}</RecordTableInlineCell>
);

const Amount = ({ deal }: { deal: Deal }) => (
  <TextCell align="end">{useMoney()(deal.totalAmount, deal.currency)}</TextCell>
);

const CloseDate = ({ deal }: { deal: Deal }) => (
  <TextCell>{useDates().date(deal.closeDate)}</TextCell>
);

/** The deal's stage as a tinted pill in the stage's colour. */
const StageCell = ({ stage }: { stage?: Pick<Stage, 'name' | 'color'> }) => (
  <TextCell>
    {stage && (
      <span
        className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-(--stage-color)/12 px-2 py-0.5 text-xs font-medium"
        style={{ '--stage-color': stage.color }}
      >
        <StageDot color={stage.color} className="size-2" />
        <span className="truncate">{stage.name}</span>
      </span>
    )}
  </TextCell>
);

const useColumns = (
  stages: Pick<Stage, 'id' | 'name' | 'color'>[],
  onOpen: (id: string) => void,
): RecordTableColumnDef<Deal>[] => {
  const { t } = useTranslation('sales');
  const priorities = usePriorityLabels();
  const stageOf = new Map(stages.map((stage) => [stage.id, stage]));

  return [
    ...leadingColumns<Deal>(onOpen),
    column<Deal>('name', t('deal', 'Deal'), FIELD_ICONS.name, 280, (deal) => (
      <RecordCell record={{ contentType: DEAL_TYPE, contentId: deal.id }}>
        {deal.number && <span className="text-muted-foreground">{deal.number} </span>}
        {deal.name}
      </RecordCell>
    )),
    column<Deal>('stage', t('stage', 'Stage'), FIELD_ICONS.stage, 160, (deal) => (
      <StageCell stage={stageOf.get(deal.stageId)} />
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
  stages: Pick<Stage, 'id' | 'name' | 'color'>[];
  filters: DealListInput;
  filtered: boolean;
  empty: ReactNode;
  onOpen: (id: string) => void;
}) => {
  const columns = useColumns(stages, onOpen);

  const query = useInfiniteQuery(
    orpc.deals.list.infiniteOptions({
      input: (cursor) => ({ ...filters, pipelineId, limit: PAGE, cursor }),
      initialPageParam: noCursor(),
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <CursorTable
      tableId="sales_deals"
      columns={columns}
      rows={rows}
      loading={query.isPending}
      error={query.error}
      retry={() => void query.refetch()}
      hasNextPage={query.hasNextPage}
      fetchNextPage={() => void query.fetchNextPage()}
      filtered={filtered}
      empty={empty}
    >
      <DealsCommandBar rows={rows} />
    </CursorTable>
  );
};
