import { useInfiniteQuery } from '@tanstack/react-query';
import { Badge, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Member } from '~/components/Member.tsx';
import { RecordRows } from '~/components/RecordRows.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { useDates } from '~/lib/format.ts';
import { noCursor } from '~/lib/useLoadMore.ts';
import { orpc } from '~/orpc.ts';
import { type AssignmentRun, useAssignmentLabels } from './labels.ts';

const PAGE = 20;

/** While a run is going its counts move: look again this often. */
export const WATCH_MS = 5000;

/** The assignment's runs, newest first; looked at again while one is going. */
export const useRuns = (assignmentId: string) =>
  useInfiniteQuery({
    ...orpc.loyaltyAssignments.runs.infiniteOptions({
      input: (cursor) => ({ assignmentId, limit: PAGE, cursor }),
      initialPageParam: noCursor(),
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
    refetchInterval: (query) =>
      query.state.data?.pages[0]?.items[0]?.status === 'running' ? WATCH_MS : false,
  });

const Run = ({ run }: { run: AssignmentRun }) => {
  const { t } = useTranslation('sales');
  const labels = useAssignmentLabels();
  const format = useFormat();
  const dates = useDates();

  return (
    <li className="flex flex-col gap-1 border-b px-2 py-2 text-sm last:border-b-0">
      <span className="flex flex-wrap items-center gap-2">
        <span className="tabular-nums">{dates.dateTime(run.startedAt)}</span>
        <Badge variant={run.status === 'failed' ? 'destructive' : 'secondary'}>
          {labels.run[run.status]}
        </Badge>
        {run.startedBy ? (
          <Member id={run.startedBy} />
        ) : (
          <span className="text-muted-foreground">
            {t('assignment-by-schedule', 'By schedule')}
          </span>
        )}
      </span>
      <span className="text-muted-foreground">
        {t('assignment-totals', '{{awarded}} given · {{skipped}} skipped · {{failed}} failed', {
          awarded: format.number(run.awarded),
          skipped: format.number(run.skipped),
          failed: format.number(run.failed),
        })}
      </span>
      {run.error && <span className="text-destructive">{run.error}</span>}
    </li>
  );
};

/** Each run: when, who started it (the schedule, or a member by Run now), how it went. */
export const RunsSection = ({ assignmentId }: { assignmentId: string }) => {
  const { t } = useTranslation('sales');
  const runs = useRuns(assignmentId);
  const items = runs.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <SettingsSection
      title={t('assignment-runs-title', 'Runs')}
      description={t('assignment-runs-hint', 'Each run gives it to whoever has not had it yet.')}
    >
      <RecordRows loading={runs.isPending} error={runs.error} empty={!items.length} pages={runs}>
        {items.map((run) => (
          <Run key={run.id} run={run} />
        ))}
      </RecordRows>
    </SettingsSection>
  );
};
