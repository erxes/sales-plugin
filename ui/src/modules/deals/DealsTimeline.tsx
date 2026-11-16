import { IconTimelineEvent } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import Gantt, { type GanttTask } from 'frappe-gantt';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { EmptyState, ErrorState, Loading } from '~/components/States.tsx';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { DealListInput, TimelineDeal } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import themeCss from './ganttTheme.css?inline';

const DAY = 86_400_000;

/**
 * frappe-gantt's stylesheet and its colours in web's tokens, added once. Not through
 * `addPluginStyles`, which keeps only Tailwind utilities.
 */
const addGanttStyles = () => {
  if (document.querySelector('style[data-sales-gantt]')) return;

  const style = document.createElement('style');

  style.dataset.salesGantt = '';
  style.textContent = themeCss;
  document.head.append(style);
};

/** A dragged bar's dates wait this long, so a chain of moved bars saves once. */
const SAVE_AFTER_MS = 400;

/**
 * A deal as a bar: from its start to its close date. One with a single date lasts that day;
 * one with none sits on today, faded, until dragged.
 */
const taskOf = (deal: TimelineDeal, today: Date): GanttTask => {
  const start = deal.startDate ?? deal.closeDate ?? today;
  const end = deal.closeDate ?? new Date(start.getTime() + DAY - 1);

  return {
    id: deal.id,
    name: deal.number ? `${deal.number} · ${deal.name}` : deal.name,
    start,
    end,
    progress: deal.isComplete ? 100 : 0,
    dependencies: deal.relations.map((relation) => relation.dealId),
    custom_class: [
      deal.startDate || deal.closeDate ? '' : 'sales-gantt-undated',
      deal.isComplete ? 'sales-gantt-done' : '',
    ]
      .filter(Boolean)
      .join(' '),
  };
};

/** frappe-gantt draws into the element; React owns the element only. */
const GanttChart = ({
  deals,
  readonly,
  onOpen,
  onDates,
}: {
  deals: TimelineDeal[];
  readonly: boolean;
  onOpen: (id: string) => void;
  onDates: (id: string, start: Date, end: Date) => void;
}) => {
  const element = useRef<HTMLDivElement>(null);
  const chart = useRef<Gantt | null>(null);
  const handlers = useRef({ onOpen, onDates });

  useEffect(() => {
    handlers.current = { onOpen, onDates };
  }, [onOpen, onDates]);

  useEffect(() => {
    if (!element.current) return;

    addGanttStyles();

    const today = new Date();
    const tasks = deals.map((deal) => taskOf(deal, today));

    if (chart.current) {
      chart.current.refresh(tasks);

      return;
    }

    chart.current = new Gantt(element.current, tasks, {
      view_mode: 'Week',
      view_mode_select: true,
      today_button: true,
      readonly,
      readonly_progress: true,
      popup: false,
      bar_height: 24,
      padding: 14,
      on_click: (task) => handlers.current.onOpen(task.id),
      on_date_change: (task, start, end) => handlers.current.onDates(task.id, start, end),
    });
  }, [deals, readonly]);

  return <div ref={element} data-sales-gantt-chart="" className="min-h-0 flex-1 overflow-hidden" />;
};

/**
 * The pipeline's deals on a timeline (old erxes' Gantt view): drag a bar to move its dates,
 * drag its ends to change them; arrows run from the deals a deal waits for. Clicking a bar
 * opens the deal.
 */
export const DealsTimeline = ({
  pipelineId,
  filters,
  onOpen,
}: {
  pipelineId: string;
  filters: DealListInput;
  onOpen: (id: string) => void;
}) => {
  const { t } = useTranslation('sales');
  const me = useMe();

  const timeline = useQuery(
    orpc.deals.timeline.queryOptions({ input: { pipelineId, ...filters } }),
  );

  const save = useMutation(
    orpc.deals.saveTimeline.mutationOptions(useMutationHandlers([orpc.deals.key()])),
  );

  const pending = useRef(new Map<string, { startDate: Date; closeDate: Date }>());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const onDates = (id: string, startDate: Date, closeDate: Date) => {
    pending.current.set(id, { startDate, closeDate });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const items = [...pending.current].map(([dealId, dates]) => ({ id: dealId, ...dates }));

      pending.current.clear();
      save.mutate({ items });
    }, SAVE_AFTER_MS);
  };

  if (timeline.error) {
    return <ErrorState error={timeline.error} retry={() => void timeline.refetch()} />;
  }

  if (timeline.isPending) return <Loading />;

  if (!timeline.data.data.length) {
    return (
      <EmptyState
        icon={<IconTimelineEvent />}
        title={t('no-deals-on-timeline', 'Nothing on the timeline')}
        description={t(
          'timeline-hint',
          'Deals show here from their start to their close date. Drag a bar to change them.',
        )}
      />
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {timeline.data.truncated && (
        <p className="px-4 py-2 text-xs text-muted-foreground">
          {t('timeline-truncated', 'Showing the first {{count}} deals. Filter to see the rest.', {
            count: timeline.data.data.length,
          })}
        </p>
      )}
      <GanttChart
        deals={timeline.data.data}
        readonly={!me.can('deal.manage')}
        onOpen={onOpen}
        onDates={onDates}
      />
    </div>
  );
};
