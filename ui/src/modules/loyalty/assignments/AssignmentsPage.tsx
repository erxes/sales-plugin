import { IconAward, IconGift, IconPlus } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import {
  Badge,
  Button,
  ListFilter,
  PageContainer,
  PageHeader,
  type RecordTableColumnDef,
  type TListFilterField,
  useFormat,
  useListFilterParams,
  ViewBar,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { column, CursorTable, NameCell, TextCell } from '~/components/CursorTable.tsx';
import { PageBreadcrumb } from '~/components/PageBreadcrumb.tsx';
import { EmptyState } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates } from '~/lib/format.ts';
import { useMe } from '~/lib/me.ts';
import { noCursor } from '~/lib/useLoadMore.ts';
import { orpc } from '~/orpc.ts';
import { OWNER_TYPES, useLoyaltyLabels } from '@/loyalty/labels.ts';
import {
  ASSIGNMENT_REWARDS,
  ASSIGNMENT_SCHEDULES,
  ASSIGNMENT_STATUSES,
  type Assignment,
  isPaused,
  useAssignmentLabels,
} from './labels.ts';

const PAGE = 50;

/** Every field the assignments narrow by; the API applies them (`modules/loyalty/assignments`). */
const useAssignmentFields = (): TListFilterField[] => {
  const { t } = useTranslation('sales');
  const labels = useAssignmentLabels();
  const owners = useLoyaltyLabels().ownerType;

  return [
    { path: 'subject.title', label: t('title', 'Title'), type: 'text', icon: FIELD_ICONS.name },
    {
      path: 'subject.status',
      label: t('status', 'Status'),
      type: 'select',
      icon: FIELD_ICONS.status,
      options: ASSIGNMENT_STATUSES.map((value) => ({ value, label: labels.status[value] })),
    },
    {
      path: 'subject.reward',
      label: t('reward', 'Reward'),
      type: 'select',
      icon: FIELD_ICONS.lottery,
      options: ASSIGNMENT_REWARDS.map((value) => ({ value, label: labels.reward[value] })),
    },
    {
      path: 'subject.ownerType',
      label: t('owner-type', 'Owner type'),
      type: 'select',
      icon: FIELD_ICONS.customer,
      options: OWNER_TYPES.map((value) => ({ value, label: owners[value] })),
    },
    {
      path: 'subject.schedule',
      label: t('schedule', 'Schedule'),
      type: 'select',
      icon: FIELD_ICONS.closeDate,
      options: ASSIGNMENT_SCHEDULES.map((value) => ({ value, label: labels.schedule[value] })),
    },
    {
      path: 'subject.createdBy',
      label: t('created-by', 'Created by'),
      type: 'member',
      icon: FIELD_ICONS.members,
    },
    {
      path: 'subject.lastRunAt',
      label: t('last-run', 'Last run'),
      type: 'date',
      icon: FIELD_ICONS.paid,
    },
    {
      path: 'subject.createdAt',
      label: t('created', 'Created'),
      type: 'date',
      icon: FIELD_ICONS.date,
    },
  ];
};

const StatusCell = ({ assignment }: { assignment: Assignment }) => {
  const labels = useAssignmentLabels();

  return (
    <span className="flex h-8 items-center px-2">
      <Badge variant={assignment.status === 'active' ? 'success' : 'secondary'}>
        {isPaused(assignment) ? labels.paused : labels.status[assignment.status]}
      </Badge>
    </span>
  );
};

const Given = ({ assignment }: { assignment: Assignment }) => (
  <TextCell align="end">{useFormat().number(assignment.awarded)}</TextCell>
);

const LastRun = ({ assignment }: { assignment: Assignment }) => (
  <TextCell>{useDates().dateTime(assignment.lastRunAt) || '—'}</TextCell>
);

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<Assignment>[] => {
  const { t } = useTranslation('sales');
  const labels = useAssignmentLabels();
  const owners = useLoyaltyLabels().ownerType;

  return [
    column<Assignment>('name', t('title', 'Title'), FIELD_ICONS.name, 240, (assignment) => (
      <NameCell onOpen={() => onOpen(assignment.id)}>{assignment.title}</NameCell>
    )),
    column<Assignment>('status', t('status', 'Status'), FIELD_ICONS.status, 120, (assignment) => (
      <StatusCell assignment={assignment} />
    )),
    column<Assignment>('reward', t('reward', 'Reward'), FIELD_ICONS.lottery, 120, (assignment) => (
      <TextCell>{labels.reward[assignment.reward]}</TextCell>
    )),
    column<Assignment>(
      'ownerType',
      t('owner-type', 'Owner type'),
      FIELD_ICONS.customer,
      140,
      (assignment) => <TextCell>{owners[assignment.ownerType]}</TextCell>,
    ),
    column<Assignment>(
      'schedule',
      t('schedule', 'Schedule'),
      FIELD_ICONS.closeDate,
      120,
      (assignment) => <TextCell>{labels.schedule[assignment.schedule]}</TextCell>,
    ),
    column<Assignment>(
      'awarded',
      t('assignment-given', 'Given'),
      FIELD_ICONS.amount,
      100,
      (assignment) => <Given assignment={assignment} />,
    ),
    column<Assignment>(
      'lastRunAt',
      t('last-run', 'Last run'),
      FIELD_ICONS.paid,
      170,
      (assignment) => <LastRun assignment={assignment} />,
    ),
  ];
};

/** `/sales/loyalty/assignments`: rewards given to lists of owners, newest first. */
export const AssignmentsPage = () => {
  const { t } = useTranslation('sales');
  const filters = useListFilterParams();
  const navigate = useNavigate();
  const open = (id: string) => void navigate(paths.loyaltyAssignment(id));
  const fields = useAssignmentFields();
  const columns = useColumns(open);

  const assignments = useInfiniteQuery(
    orpc.loyaltyAssignments.list.infiniteOptions({
      input: (cursor) => ({ ...filters, limit: PAGE, cursor }),
      initialPageParam: noCursor(),
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const addButton = useMe().can('loyalty_assignment.manage') && (
    <Button onClick={() => open('new')}>
      <IconPlus />
      {t('add-assignment', 'Add assignment')}
    </Button>
  );

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start variant="flush">
          <PageBreadcrumb
            items={[
              { label: t('loyalty', 'Loyalty'), icon: IconAward },
              { label: t('loyalty-assignments', 'Assignments') },
            ]}
          />
        </PageHeader.Start>
        {addButton && <PageHeader.End>{addButton}</PageHeader.End>}
      </PageHeader>
      <ViewBar
        recordType="sales:loyalty_assignment"
        allLabel={t('all-assignments', 'All assignments')}
      >
        <ListFilter
          id="sales-loyalty-assignments"
          recordType="sales:loyalty_assignment"
          fields={fields}
          totalCount={assignments.data?.pages[0]?.totalCount}
        />
      </ViewBar>
      <CursorTable
        tableId="sales_loyalty_assignments"
        columns={columns}
        rows={assignments.data?.pages.flatMap((page) => page.items) ?? []}
        loading={assignments.isPending}
        error={assignments.error}
        retry={() => void assignments.refetch()}
        hasNextPage={assignments.hasNextPage}
        fetchNextPage={() => void assignments.fetchNextPage()}
        filtered={Boolean(filters.filter || filters.search)}
        empty={
          <EmptyState
            icon={<IconGift />}
            title={t('no-assignments', 'No assignments yet')}
            description={t(
              'no-assignments-hint',
              'An assignment gives points, a coupon, a voucher or a tier to a segment or to picked owners, each once.',
            )}
            action={addButton}
          />
        }
      />
    </PageContainer>
  );
};
