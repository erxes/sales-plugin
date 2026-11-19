import { IconAward, IconCalendarRepeat } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import type { Client } from '@sales/api';
import { Badge } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { SettingsPage, SettingsSection } from '~/components/SettingsPage.tsx';
import { useDates } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';

type RunStatus = Awaited<ReturnType<Client['loyaltyWallets']['runs']>>;

/** What the next hourly run will do. */
const NextRun = ({ status }: { status: RunStatus }) => {
  const { t } = useTranslation('sales');
  const dates = useDates();

  return (
    <SettingsSection
      title={t('next-run', 'Next run')}
      description={t('next-run-at', '{{date}}, in {{zone}}', {
        date: dates.dateTime(status.nextRunAt),
        zone: status.timeZone,
      })}
    >
      <ul className="flex flex-col gap-1 text-sm">
        <li>
          {t('run-releasing', '{{count}} pending earnings become spendable', {
            count: status.releasing,
          })}
        </li>
        <li>{t('run-expiring', '{{count}} earnings expire', { count: status.expiring })}</li>
        {status.resets.map((reset) => (
          <li key={reset.walletId}>
            {t('run-reset', '{{name}} resets {{count}} accounts for the period from {{date}}', {
              name: reset.name,
              count: reset.accounts,
              date: dates.date(reset.boundary),
            })}
          </li>
        ))}
      </ul>
    </SettingsSection>
  );
};

/** The last runs that had work: when, how they ended and what they moved. */
const LastRuns = ({ runs }: { runs: RunStatus['runs'] }) => {
  const { t } = useTranslation('sales');
  const dates = useDates();

  const labels = {
    running: t('run-running', 'Running'),
    done: t('run-done', 'Done'),
    failed: t('run-failed', 'Failed'),
  };

  return (
    <SettingsSection title={t('last-runs', 'Last runs')}>
      {runs.length === 0 && (
        <p className="text-sm text-muted-foreground">{t('no-runs', 'No run has had work yet.')}</p>
      )}
      <ul className="flex flex-col divide-y text-sm">
        {runs.map((run) => (
          <li key={run.id} className="flex flex-wrap items-center gap-2 py-2">
            <span className="tabular-nums">{dates.dateTime(run.startedAt)}</span>
            <Badge variant={run.status === 'failed' ? 'destructive' : 'secondary'}>
              {labels[run.status]}
            </Badge>
            <span className="text-muted-foreground">
              {t(
                'run-counts',
                '{{released}} released · {{expired}} expired · {{reset}} reset · {{failed}} failed',
                {
                  released: run.released,
                  expired: run.expired,
                  reset: run.reset,
                  failed: run.failed,
                },
              )}
            </span>
            {run.error && <span className="w-full text-xs text-destructive-text">{run.error}</span>}
          </li>
        ))}
      </ul>
    </SettingsSection>
  );
};

/**
 * `/sales/settings/loyalty/runs`: the hourly run that releases pending points, expires old ones
 * and resets wallets; what the next one will do and how the last ones went.
 */
export const RunsPage = () => {
  const { t } = useTranslation('sales');
  const status = useQuery(orpc.loyaltyWallets.runs.queryOptions());

  return (
    <SettingsPage
      parent={{ label: t('loyalty', 'Loyalty'), icon: IconAward }}
      title={t('period-runs', 'Period runs')}
      icon={IconCalendarRepeat}
      query={status}
    >
      {status.data && (
        <>
          <NextRun status={status.data} />
          <LastRuns runs={status.data.runs} />
        </>
      )}
    </SettingsPage>
  );
};
