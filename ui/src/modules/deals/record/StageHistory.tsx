import { memberQueries } from '@erxes/core-contract/client';
import type { Client } from '@sales/api';
import { useQuery } from '@tanstack/react-query';
import { Badge, cn, MemberInline, PanelSection, Skeleton, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useNow } from '~/lib/useNow.ts';
import { orpc } from '~/orpc.ts';

type Entry = Awaited<ReturnType<Client['deals']['stageHistory']>>[number];

const closed = (entry: Entry | undefined) =>
  entry?.probability === 'won' || entry?.probability === 'lost';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How long, in its largest whole unit: "3d", "5h", "12m". */
const useDuration = () => {
  const { t } = useTranslation('sales');
  const format = useFormat();

  return (ms: number) => {
    const count = (unit: number) => format.number(Math.floor(Math.max(0, ms) / unit));

    if (ms >= DAY) return t('duration-days', '{{n}}d', { n: count(DAY) });

    if (ms >= HOUR) return t('duration-hours', '{{n}}h', { n: count(HOUR) });

    return t('duration-minutes', '{{n}}m', { n: count(MINUTE) });
  };
};

/** What happened: made in a stage, found there when the history began, or moved. */
const useTitle = () => {
  const { t } = useTranslation('sales');

  return (entry: Entry, first: boolean) => {
    const removed = t('removed-stage', 'Removed stage');
    const stage = entry.stageName ?? removed;

    if (!first) {
      return t('stage-moved', '{{from}} → {{to}}', {
        from: entry.fromStageName ?? removed,
        to: stage,
      });
    }

    // Deals made before the history began start where they stood then, moved by nobody.
    return entry.movedBy
      ? t('created-in', 'Created in {{stage}}', { stage })
      : t('stage-entered', 'Entered {{stage}}', { stage });
  };
};

/** One stage the deal entered: how it got there, who moved it, when, and how long it stayed. */
const Row = ({
  entry,
  previous,
  until,
  now,
}: {
  entry: Entry;
  previous: Entry | undefined;
  /** When it left the stage; null while it is still there. */
  until: number | null;
  now: number;
}) => {
  const { t } = useTranslation('sales');
  const format = useFormat();
  const duration = useDuration();
  const title = useTitle();
  const stay = duration((until ?? now) - new Date(entry.createdAt).getTime());
  const otherPipeline = previous && previous.pipelineId !== entry.pipelineId;

  return (
    <li className="relative flex gap-2.5 pb-3 last:pb-0">
      <span
        aria-hidden="true"
        className={cn(
          'mt-1 size-2 shrink-0 rounded-full',
          entry.probability === 'won' && 'bg-success',
          entry.probability === 'lost' && 'bg-destructive',
          !closed(entry) && (until === null ? 'bg-primary' : 'bg-border'),
        )}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium">
          <span>{title(entry, !previous)}</span>
          {otherPipeline && entry.pipelineName && (
            <span className="font-normal text-muted-foreground">{entry.pipelineName}</span>
          )}
          {entry.probability === 'won' && (
            <Badge variant="success" size="sm">
              {t('won', 'Won')}
            </Badge>
          )}
          {entry.probability === 'lost' && (
            <Badge variant="destructive" size="sm">
              {t('lost', 'Lost')}
            </Badge>
          )}
          {closed(previous) && !closed(entry) && (
            <Badge variant="warning" size="sm">
              {t('reopened', 'Reopened')}
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
          {entry.movedBy && (
            <MemberInline memberId={entry.movedBy} members={memberQueries} size="xs" />
          )}
          <time
            dateTime={new Date(entry.createdAt).toISOString()}
            title={format.dateTime(entry.createdAt)}
          >
            {format.relative(entry.createdAt, now)}
          </time>
          <span aria-hidden="true">·</span>
          <span>
            {until === null
              ? t('stage-stay-now', '{{duration}} so far', { duration: stay })
              : t('stage-stay', 'Stayed {{duration}}', { duration: stay })}
          </span>
        </div>
      </div>
    </li>
  );
};

/**
 * Each stage the deal entered, oldest first: where it was made, every move and who made it,
 * won and lost, reopened when it left either, and how long it stayed in each stage.
 */
export const StageHistory = ({ dealId }: { dealId: string }) => {
  const { t } = useTranslation('sales');
  const history = useQuery(orpc.deals.stageHistory.queryOptions({ input: { id: dealId } }));
  const now = useNow();
  const entries = history.data ?? [];

  return (
    <PanelSection title={t('stage-history', 'Stage history')}>
      {history.isPending && <Skeleton className="h-12" />}
      {history.error && <p className="text-xs text-destructive-text">{history.error.message}</p>}
      {entries.length > 0 && (
        <ol aria-label={t('stage-history', 'Stage history')} className="flex flex-col px-1">
          {entries.map((entry, index) => {
            const next = entries[index + 1];

            return (
              <Row
                key={entry.id}
                entry={entry}
                previous={entries[index - 1]}
                until={next ? new Date(next.createdAt).getTime() : null}
                now={now}
              />
            );
          })}
        </ol>
      )}
    </PanelSection>
  );
};
