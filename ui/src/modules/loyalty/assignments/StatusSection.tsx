import {
  IconArchive,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlayerTrackNext,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Badge, Button, useConfirm, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { useDates } from '~/lib/format.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { client, orpc } from '~/orpc.ts';
import { AssignmentSentence } from './AssignmentSentence.tsx';
import { type Assignment, isPaused, useAssignmentLabels } from './labels.ts';

type Action = 'activate' | 'pause' | 'runNow' | 'archive';

const StatusBadge = ({ assignment }: { assignment: Assignment }) => {
  const labels = useAssignmentLabels();

  if (isPaused(assignment)) return <Badge variant="warning">{labels.paused}</Badge>;

  return (
    <Badge variant={assignment.status === 'active' ? 'success' : 'secondary'}>
      {labels.status[assignment.status]}
    </Badge>
  );
};

/** What the member may do with it now: start or stop it, run it outside its schedule, archive it. */
const Actions = ({ assignment, running }: { assignment: Assignment; running: boolean }) => {
  const { t } = useTranslation('sales');
  const { confirm } = useConfirm();

  const act = useMutation({
    ...useMutationHandlers([orpc.loyaltyAssignments.key()]),
    mutationFn: async (action: Action) => {
      await client.loyaltyAssignments[action]({ id: assignment.id });
    },
  });

  const { status } = assignment;

  const archive = () =>
    void confirm({
      message: t(
        'archive-assignment-confirm',
        'Archive {{title}}? It never runs again; what it gave stays.',
        { title: assignment.title },
      ),
    }).then(() => act.mutate('archive'));

  return (
    <div className="flex flex-wrap gap-2">
      {status === 'draft' && (
        <Button disabled={act.isPending} onClick={() => act.mutate('activate')}>
          <IconPlayerPlay />
          {isPaused(assignment) ? t('resume', 'Resume') : t('activate', 'Activate')}
        </Button>
      )}
      {(status === 'active' || status === 'done') && (
        <Button
          variant="secondary"
          disabled={act.isPending || running}
          onClick={() => act.mutate('runNow')}
        >
          <IconPlayerTrackNext />
          {t('run-now', 'Run now')}
        </Button>
      )}
      {status === 'active' && (
        <Button variant="secondary" disabled={act.isPending} onClick={() => act.mutate('pause')}>
          <IconPlayerPause />
          {t('pause', 'Pause')}
        </Button>
      )}
      {status !== 'archived' && (
        <Button variant="ghost" disabled={act.isPending} onClick={archive}>
          <IconArchive />
          {t('archive', 'Archive')}
        </Button>
      )}
    </div>
  );
};

/** Where it stands: its status, the sentence of what it does, what it has given, the actions. */
export const StatusSection = ({
  assignment,
  running,
}: {
  assignment: Assignment;
  running: boolean;
}) => {
  const { t } = useTranslation('sales');
  const format = useFormat();
  const dates = useDates();
  const canManage = useMe().can('loyalty_assignment.manage');

  return (
    <SettingsSection title={t('status', 'Status')} action={<StatusBadge assignment={assignment} />}>
      <AssignmentSentence assignment={assignment} />
      <p className="text-sm text-muted-foreground">
        {[
          t('assignment-totals', '{{awarded}} given · {{skipped}} skipped · {{failed}} failed', {
            awarded: format.number(assignment.awarded),
            skipped: format.number(assignment.skipped),
            failed: format.number(assignment.failed),
          }),
          assignment.lastRunAt &&
            t('assignment-last-run', 'last run {{date}}', {
              date: dates.dateTime(assignment.lastRunAt),
            }),
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {canManage && <Actions assignment={assignment} running={running} />}
    </SettingsSection>
  );
};
