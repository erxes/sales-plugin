import { IconLayoutKanban, IconList } from '@tabler/icons-react';
import { ToggleGroup } from 'erxes-ui';
import { useQueryState } from 'nuqs';
import { useTranslation } from 'react-i18next';
import {
  MembersMenu,
  MembersValue,
  OptionsMenu,
  OptionsValue,
  TeamsMenu,
  TeamsValue,
} from '~/components/filterMenus.tsx';
import { ListFilter, type ListFilterField } from '~/components/ListFilter.tsx';
import { usePriorityLabels } from '~/components/pickers.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { type Label, PRIORITIES } from '~/lib/types.ts';

/** `?view=list` shows the deals as a table; the board is the default. */
export const useDealView = () => {
  const [view, setView] = useQueryState('view');

  return {
    view: view === 'list' ? ('list' as const) : ('board' as const),
    setView: (next: string | undefined) => void setView(next === 'list' ? 'list' : null),
  };
};

const ViewToggle = () => {
  const { t } = useTranslation('sales');
  const { view, setView } = useDealView();

  return (
    <ToggleGroup
      variant="outline"
      size="sm"
      value={[view]}
      onValueChange={([next]) => setView(next)}
    >
      <ToggleGroup.Item value="board" aria-label={t('board-view', 'Board')}>
        <IconLayoutKanban className="size-4" />
      </ToggleGroup.Item>
      <ToggleGroup.Item value="list" aria-label={t('list-view', 'List')}>
        <IconList className="size-4" />
      </ToggleGroup.Item>
    </ToggleGroup>
  );
};

/** Search, mine, assignees, priority, departments, branches and labels; board or list at the end. */
export const DealsFilter = ({ labels }: { labels: Label[] }) => {
  const { t } = useTranslation('sales');
  const priorities = usePriorityLabels();

  const priorityOptions = PRIORITIES.map((priority) => ({
    value: priority,
    label: priorities[priority],
  }));

  const labelOptions = labels.map((label) => ({
    value: label.id,
    label: label.name,
    icon: (
      <span
        className="size-2.5 shrink-0 rounded-full bg-(--label-color)"
        style={{ '--label-color': label.color }}
      />
    ),
  }));

  const fields: ListFilterField[] = [
    { key: 'mine', label: t('mine', 'Mine'), icon: FIELD_ICONS.mine },
    {
      key: 'assignees',
      label: t('assignees', 'Assignees'),
      icon: FIELD_ICONS.assignees,
      menu: <MembersMenu filterKey="assignees" multiple />,
      value: <MembersValue filterKey="assignees" />,
    },
    {
      key: 'priority',
      label: t('priority', 'Priority'),
      icon: FIELD_ICONS.priority,
      menu: <OptionsMenu filterKey="priority" options={priorityOptions} />,
      value: <OptionsValue filterKey="priority" options={priorityOptions} />,
    },
    {
      key: 'departments',
      label: t('departments', 'Departments'),
      icon: FIELD_ICONS.department,
      menu: <TeamsMenu filterKey="departments" kind="department" multiple />,
      value: <TeamsValue filterKey="departments" kind="department" />,
    },
    {
      key: 'branches',
      label: t('branches', 'Branches'),
      icon: FIELD_ICONS.branch,
      menu: <TeamsMenu filterKey="branches" kind="branch" multiple />,
      value: <TeamsValue filterKey="branches" kind="branch" />,
    },
    ...(labels.length
      ? [
          {
            key: 'labels',
            label: t('labels', 'Labels'),
            icon: FIELD_ICONS.labels,
            menu: <OptionsMenu filterKey="labels" options={labelOptions} multiple />,
            value: <OptionsValue filterKey="labels" options={labelOptions} />,
          },
        ]
      : []),
  ];

  return <ListFilter id="sales-deals-filter" fields={fields} end={<ViewToggle />} />;
};
