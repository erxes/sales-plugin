import { IconTimelineEvent } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Select } from 'erxes-ui';
import Gantt, { type GanttTask, type GanttViewMode } from 'frappe-gantt';
import { useEffect, useRef, useState } from 'react';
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

  // Both dates: start to close. Only one (a close date alone started and ended the bar on the same
  // instant, a sliver) or none: that whole day.
  const end =
    deal.startDate && deal.closeDate ? deal.closeDate : new Date(start.getTime() + DAY - 1);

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

const SCALES: GanttViewMode[] = ['Day', 'Week', 'Month', 'Year'];

/** The timeline's scale and a jump to today, above the chart. */
const ScaleControls = ({
  scale,
  onScale,
  onToday,
}: {
  scale: GanttViewMode;
  onScale: (scale: GanttViewMode) => void;
  onToday: () => void;
}) => {
  const { t } = useTranslation('sales');

  const names: Record<GanttViewMode, string> = {
    Day: t('scale-day', 'Day'),
    Week: t('scale-week', 'Week'),
    Month: t('scale-month', 'Month'),
    Year: t('scale-year', 'Year'),
  };

  return (
    <div className="flex items-center gap-2 px-4 py-2">
      <Select
        value={scale}
        onValueChange={(next) => {
          const picked = SCALES.find((one) => one === next);

          if (picked) onScale(picked);
        }}
      >
        <Select.Trigger aria-label={t('timeline-scale', 'Time scale')} className="w-32">
          <Select.Value>{names[scale]}</Select.Value>
        </Select.Trigger>
        <Select.Content>
          {SCALES.map((one) => (
            <Select.Item key={one} value={one}>
              {names[one]}
            </Select.Item>
          ))}
        </Select.Content>
      </Select>
      <Button variant="outline" size="sm" onClick={onToday}>
        {t('today', 'Today')}
      </Button>
    </div>
  );
};

/**
 * frappe-gantt scrolls the chart in a box of its own: named `label`, it takes focus, so the
 * keyboard scrolls it too.
 */
const focusable = (chart: HTMLElement, label: string) => {
  const box = chart.querySelector('.gantt-container');

  box?.setAttribute('tabindex', '0');
  box?.setAttribute('role', 'region');
  box?.setAttribute('aria-label', label);
};

/**
 * frappe-gantt draws into the element; React owns the element only, and the scale and Today
 * controls above it: the library's own are English and unnamed. `language` names its months.
 */
const GanttChart = ({
  deals,
  readonly,
  language,
  label,
  onOpen,
  onDates,
}: {
  deals: TimelineDeal[];
  readonly: boolean;
  language: string;
  label: string;
  onOpen: (id: string) => void;
  onDates: (id: string, start: Date, end: Date) => void;
}) => {
  const [scale, setScale] = useState<GanttViewMode>('Week');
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
      view_mode_select: false,
      today_button: false,
      language,
      readonly,
      readonly_progress: true,
      popup: false,
      bar_height: 24,
      padding: 14,
      on_click: (task) => handlers.current.onOpen(task.id),
      on_date_change: (task, start, end) => handlers.current.onDates(task.id, start, end),
    });
    focusable(element.current, label);
  }, [deals, readonly, language, label]);

  return (
    <>
      <ScaleControls
        scale={scale}
        onScale={(picked) => {
          setScale(picked);
          chart.current?.change_view_mode(picked, true);
        }}
        onToday={() => chart.current?.scroll_current()}
      />
      <div ref={element} data-sales-gantt-chart="" className="min-h-0 flex-1 overflow-hidden" />
    </>
  );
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
  const { t, i18n } = useTranslation('sales');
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
            defaultValue_one: 'Showing the first deal. Filter to see the rest.',
            count: timeline.data.data.length,
          })}
        </p>
      )}
      {/* Months are named in the member's language; a new one draws the chart again. */}
      <GanttChart
        key={i18n.language}
        language={i18n.language}
        label={t('timeline', 'Timeline')}
        deals={timeline.data.data}
        readonly={!me.can('deal.manage')}
        onOpen={onOpen}
        onDates={onDates}
      />
    </div>
  );
};
