import { IconRefresh, IconSearch } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Sheet, Spinner, toast, useConfirm, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DetailRow as Row } from '~/components/DetailRow.tsx';
import { FormSection } from '~/components/FormSection.tsx';
import { ErrorState, Loading } from '~/components/States.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates } from '~/lib/format.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { SyncLog } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { DealLink } from '@/ebarimt/receipts/ReceiptSource.tsx';
import { useErkhetLabels } from '@/erkhet/labels.ts';
import { POS_ORDER_TYPE } from '@/pos/record/posRecords.ts';
import { SyncStatus } from './SyncLogsTable.tsx';

/** What was sent: a deal or POS order opens in core's panel; a catalog entry shows its kind. */
const Source = ({ log }: { log: SyncLog }) => {
  const labels = useErkhetLabels();
  const { open } = useOpenRecord();

  if (log.contentType === 'deal') return <DealLink dealId={log.contentId} />;

  if (log.contentType === 'pos_order') {
    return (
      <Button
        variant="ghost"
        size="sm"
        onClick={() => open({ contentType: POS_ORDER_TYPE, contentId: log.contentId })}
      >
        {labels.contentType[log.contentType]}
      </Button>
    );
  }

  return <>{labels.contentType[log.contentType]}</>;
};

/** Sends a failed document again; asks Erkhet whether a deal or order is there. */
const Actions = ({ log }: { log: SyncLog }) => {
  const { t } = useTranslation('sales');
  const { confirm } = useConfirm();
  const canChange = useMe().can('erkhet.manage');

  const retry = useMutation(
    orpc.erkhet.retry.mutationOptions(useMutationHandlers([orpc.erkhet.key()])),
  );

  const check = useMutation(
    orpc.erkhet.checkSynced.mutationOptions({
      onSuccess: ([answer]) =>
        toast({
          title: answer?.synced
            ? t('erkhet-has-it', 'Erkhet has it')
            : t('erkhet-lacks-it', 'Erkhet does not have it'),
          description: answer?.synced
            ? [answer.date, answer.billNumber].filter(Boolean).join(' · ')
            : undefined,
        }),
      onError: (error) => toast({ variant: 'destructive', title: error.message }),
    }),
  );

  const isOrder = log.contentType === 'deal' || log.contentType === 'pos_order';

  return (
    <>
      {isOrder && (
        <Button
          size="sm"
          variant="outline"
          disabled={check.isPending}
          onClick={() => check.mutate({ ids: [log.contentId] })}
        >
          {check.isPending ? <Spinner size="sm" /> : <IconSearch className="size-4" />}
          {t('erkhet-check', 'Check in Erkhet')}
        </Button>
      )}
      {canChange && log.status === 'failed' && (
        <Button
          size="sm"
          variant="outline"
          disabled={retry.isPending}
          onClick={() =>
            void confirm({
              message: t('erkhet-retry-confirm', 'Send this to Erkhet again?'),
            }).then(() => retry.mutate({ id: log.id }))
          }
        >
          {retry.isPending ? <Spinner size="sm" /> : <IconRefresh className="size-4" />}
          {t('resend', 'Send again')}
        </Button>
      )}
    </>
  );
};

const Json = ({
  title,
  value,
  error,
}: {
  title: string;
  value: unknown;
  error?: string | null;
}) => {
  const { t } = useTranslation('sales');

  return (
    <FormSection title={title}>
      {error && <p className="text-xs text-destructive">{error}</p>}
      <pre className="styled-scroll max-h-80 overflow-auto rounded-md bg-muted p-3 text-xs">
        {value === null || value === undefined
          ? t('no-response', 'No response yet')
          : JSON.stringify(value, null, 2)}
      </pre>
    </FormSection>
  );
};

const Details = ({ log }: { log: SyncLog }) => {
  const { t } = useTranslation('sales');
  const dates = useDates();

  return (
    <>
      <div className="flex flex-col gap-1">
        <Row icon={FIELD_ICONS.status} label={t('status', 'Status')}>
          <SyncStatus log={log} />
        </Row>
        <Row icon={FIELD_ICONS.source} label={t('source', 'Source')}>
          <Source log={log} />
        </Row>
        <Row icon={FIELD_ICONS.name} label={t('erkhet-action', 'Action')}>
          <span className="font-mono">{log.action}</span>
        </Row>
        <Row icon={FIELD_ICONS.date} label={t('created', 'Created')}>
          {dates.dateTime(log.createdAt)}
        </Row>
        <Row icon={FIELD_ICONS.paid} label={t('erkhet-sent-at', 'Last sent')}>
          {log.sentAt ? dates.dateTime(log.sentAt) : ''}
        </Row>
      </div>
      <Json title={t('erkhet-request', 'Sent')} value={log.request} />
      <Json
        title={t('erkhet-response', 'Erkhet answered')}
        value={log.response}
        error={log.error}
      />
    </>
  );
};

/** One sync opened from the history (`?log=<id>`). */
export const SyncLogSheet = ({ id, onClose }: { id: string; onClose: () => void }) => {
  const { t } = useTranslation('sales');
  const log = useQuery(orpc.erkhet.syncLog.queryOptions({ input: { id } }));

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <Sheet.View size="lg">
        <Sheet.Header>
          <Sheet.Title>
            <span className="block truncate">{log.data?.action ?? t('erkhet-sync', 'Sync')}</span>
          </Sheet.Title>
          <Sheet.Description className="sr-only">{t('erkhet-sync', 'Sync')}</Sheet.Description>
          {log.data && <Actions log={log.data} />}
          <Sheet.Close />
        </Sheet.Header>
        <Sheet.Content className="min-h-0 overflow-y-auto">
          <div className="flex flex-col gap-2">
            {log.error && <ErrorState error={log.error} retry={() => void log.refetch()} />}
            {log.isPending && <Loading />}
            {log.data && <Details log={log.data} />}
          </div>
        </Sheet.Content>
      </Sheet.View>
    </Sheet>
  );
};
