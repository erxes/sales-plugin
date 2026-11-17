import {
  IconCheck,
  IconClockHour4,
  IconPencil,
  IconPlayerPause,
  IconPlayerPlay,
  IconTimelineEvent,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Input, PanelField, PanelSection, Popover } from 'erxes-ui';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MultiPicker } from '~/components/Picker.tsx';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { DealDetail } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

type Track = NonNullable<DealDetail['timeTrack']>;

/** `1:05:12`: hours, minutes and seconds spent. */
export const formatSpent = (seconds: number) => {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;

  return `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
};

/** `1:30` or `90` (minutes) to seconds; null when it isn't a time. */
export const parseSpent = (text: string) => {
  const match = /^\s*(?:(\d+):)?(\d{1,4})\s*$/.exec(text);

  if (!match) return null;

  return (Number(match[1] ?? 0) * 60 + Number(match[2])) * 60;
};

/** Seconds spent, counting the run in progress, refreshed every second while it runs. */
const useSpent = (track: Track | null) => {
  const [now, setNow] = useState(() => Date.now());
  const startedAt = track?.startedAt;

  useEffect(() => {
    if (!startedAt) return;

    const timer = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(timer);
  }, [startedAt]);

  const run = startedAt ? Math.max(0, Math.round((now - Date.parse(startedAt)) / 1000)) : 0;

  return (track?.spentSeconds ?? 0) + run;
};

/** Correct the total by hand, in hours and minutes. */
const EditSpent = ({ spent, onSave }: { spent: number; onSave: (seconds: number) => void }) => {
  const { t } = useTranslation('sales');
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const seconds = parseSpent(text);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setText(formatSpent(spent).slice(0, -3));
      }}
    >
      <Popover.Trigger
        render={
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('edit-time-spent', 'Edit time spent')}
          />
        }
      >
        <IconPencil />
      </Popover.Trigger>
      <Popover.Content className="w-56" aria-label={t('edit-time-spent', 'Edit time spent')}>
        <div className="flex flex-col gap-2">
          <Input
            aria-label={t('time-spent-hours', 'Time spent (h:mm)')}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="1:30"
          />
          <Button
            disabled={seconds === null}
            onClick={() => {
              if (seconds === null) return;

              onSave(seconds);
              setOpen(false);
            }}
          >
            {t('save', 'Save')}
          </Button>
        </div>
      </Popover.Content>
    </Popover>
  );
};

/** The time tracker: start, pause and complete, and the time spent so far. */
const TimeSpent = ({ deal }: { deal: DealDetail }) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const track = deal.timeTrack;
  const spent = useSpent(track);
  const running = Boolean(track?.startedAt);
  const handlers = useMutationHandlers([orpc.deals.key()]);
  const tracking = useMutation(orpc.deals.trackTime.mutationOptions(handlers));
  const disabled = !me.can('deal.track_time') || tracking.isPending;
  const act = (action: 'start' | 'pause' | 'complete') => tracking.mutate({ id: deal.id, action });

  return (
    <PanelField icon={IconClockHour4} label={t('time-spent', 'Time spent')} cell={false}>
      <span className="flex items-center gap-1 px-2">
        <span className="tabular-nums" aria-live="off">
          {formatSpent(spent)}
        </span>
        {track?.status === 'completed' && (
          <span className="text-xs text-muted-foreground">{t('completed', 'Completed')}</span>
        )}
        <span className="ml-auto flex items-center">
          {running ? (
            <Button
              variant="ghost"
              size="icon"
              disabled={disabled}
              aria-label={t('pause', 'Pause')}
              onClick={() => act('pause')}
            >
              <IconPlayerPause />
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              disabled={disabled}
              aria-label={t('start', 'Start')}
              onClick={() => act('start')}
            >
              <IconPlayerPlay />
            </Button>
          )}
          {track && track.status !== 'completed' && (
            <Button
              variant="ghost"
              size="icon"
              disabled={disabled}
              aria-label={t('complete', 'Complete')}
              onClick={() => act('complete')}
            >
              <IconCheck />
            </Button>
          )}
          {!disabled && (
            <EditSpent
              spent={spent}
              onSave={(spentSeconds) => tracking.mutate({ id: deal.id, spentSeconds })}
            />
          )}
        </span>
      </span>
    </PanelField>
  );
};

/** The deals this one waits for, drawn as arrows on the pipeline's timeline. */
const WaitsFor = ({ deal, disabled }: { deal: DealDetail; disabled: boolean }) => {
  const { t } = useTranslation('sales');
  const label = t('waits-for', 'Waits for');
  const handlers = useMutationHandlers([orpc.deals.key()]);
  const save = useMutation(orpc.deals.saveTimeline.mutationOptions(handlers));

  const others = useQuery(
    orpc.deals.timeline.queryOptions({ input: { pipelineId: deal.pipelineId } }),
  );

  return (
    <PanelField
      icon={IconTimelineEvent}
      label={label}
      placeholder={deal.relations.length ? undefined : label}
    >
      <MultiPicker
        variant="field"
        label={label}
        disabled={disabled}
        loading={others.isPending}
        values={deal.relations.map((relation) => relation.dealId)}
        options={(others.data?.data ?? [])
          .filter((other) => other.id !== deal.id)
          .map((other) => ({ value: other.id, label: other.name }))}
        onChange={(dependsOn) =>
          save.mutate({
            items: [
              { id: deal.id, startDate: deal.startDate, closeDate: deal.closeDate, dependsOn },
            ],
          })
        }
      />
    </PanelField>
  );
};

/** Time spent on the deal and what it waits for. */
export const TimeRows = ({ deal, disabled }: { deal: DealDetail; disabled: boolean }) => {
  const { t } = useTranslation('sales');

  return (
    <PanelSection title={t('time', 'Time')} nested>
      <TimeSpent deal={deal} />
      <WaitsFor deal={deal} disabled={disabled} />
    </PanelSection>
  );
};
