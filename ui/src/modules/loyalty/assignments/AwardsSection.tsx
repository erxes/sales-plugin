import { useInfiniteQuery } from '@tanstack/react-query';
import { Badge, Button, useFormat, useOpenRecord } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Picker } from '~/components/Picker.tsx';
import { RecordRows } from '~/components/RecordRows.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { useDates } from '~/lib/format.ts';
import { noCursor } from '~/lib/useLoadMore.ts';
import { orpc } from '~/orpc.ts';
import { isOneOf } from '@/ebarimt/labels.ts';
import { tierNameOf } from '@/loyalty/labels.ts';
import { Owner } from '@/loyalty/Owner.tsx';
import { useWallets } from '@/loyalty/record/accountRecord.ts';
import { useVoucherLabels } from '@/loyalty/vouchers/labels.ts';
import { VOUCHER_TYPE } from '@/loyalty/vouchers/record/voucherRecord.ts';
import {
  type Assignment,
  type AssignmentAward,
  AWARD_STATUSES,
  useAssignmentLabels,
} from './labels.ts';
import { WATCH_MS } from './RunsSection.tsx';

const PAGE = 50;

const VARIANTS = {
  awarded: 'success',
  skipped: 'secondary',
  failed: 'destructive',
} as const satisfies Record<AssignmentAward['status'], string>;

/** What the owner got, or why not; a voucher award shows its voucher (`GivenVoucher`). */
const useOutcome = (assignment: Assignment) => {
  const { t } = useTranslation('sales');
  const wallet = (useWallets().data ?? []).find((each) => each.id === assignment.walletId);

  return (award: AssignmentAward) => {
    if (award.reason) return award.reason;

    if (award.couponCode) return t('award-code', 'Code {{code}}', { code: award.couponCode });

    return award.tier ? tierNameOf(wallet, award.tier) : '';
  };
};

/** The voucher an award gave, as it is now, opening in core's panel; one removed since says so. */
const GivenVoucher = ({ id, state }: { id: string; state: AssignmentAward['voucherState'] }) => {
  const { t } = useTranslation('sales');
  const labels = useVoucherLabels();
  const { open } = useOpenRecord();

  if (!state) return t('voucher-award-removed', 'Voucher removed');

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => open({ contentType: VOUCHER_TYPE, contentId: id })}
    >
      {t('voucher-award', 'Voucher: {{state}}', { state: labels.state[state] })}
    </Button>
  );
};

const Award = ({ award, outcome }: { award: AssignmentAward; outcome: string }) => {
  const labels = useAssignmentLabels();
  const dates = useDates();

  return (
    <li className="flex flex-wrap items-center gap-2 border-b py-2 text-sm last:border-b-0">
      <span className="min-w-0 max-w-60">
        <Owner type={award.ownerType} id={award.ownerId} />
      </span>
      <Badge variant={VARIANTS[award.status]}>{labels.award[award.status]}</Badge>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">
        {award.voucherId ? (
          <GivenVoucher id={award.voucherId} state={award.voucherState} />
        ) : (
          outcome
        )}
      </span>
      <span className="tabular-nums text-muted-foreground">{dates.dateTime(award.updatedAt)}</span>
    </li>
  );
};

/** Each owner it reached: given, or skipped or failed with why; one status at a time if picked. */
export const AwardsSection = ({
  assignment,
  running,
}: {
  assignment: Assignment;
  running: boolean;
}) => {
  const { t } = useTranslation('sales');
  const format = useFormat();
  const labels = useAssignmentLabels();
  const outcome = useOutcome(assignment);
  const [status, setStatus] = useState<AssignmentAward['status'] | null>(null);

  const awards = useInfiniteQuery({
    ...orpc.loyaltyAssignments.awards.infiniteOptions({
      input: (cursor) => ({
        assignmentId: assignment.id,
        status: status ?? undefined,
        limit: PAGE,
        cursor,
      }),
      initialPageParam: noCursor(),
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
    refetchInterval: running ? WATCH_MS : false,
  });

  const items = awards.data?.pages.flatMap((page) => page.items) ?? [];
  const total = awards.data?.pages[0]?.totalCount;

  return (
    <SettingsSection
      title={t('assignment-awards', 'Owners reached')}
      description={
        total === undefined
          ? undefined
          : t('assignment-awards-total', '{{total}} owners', { total: format.number(total) })
      }
      action={
        <Picker
          variant="outline"
          className="w-36"
          label={t('status', 'Status')}
          none={t('all-statuses', 'All statuses')}
          options={AWARD_STATUSES.map((value) => ({ value, label: labels.award[value] }))}
          value={status}
          onChange={(next) => setStatus(isOneOf(AWARD_STATUSES, next) ? next : null)}
        />
      }
    >
      <RecordRows loading={awards.isPending} error={awards.error} empty={!items.length}>
        {items.map((award) => (
          <Award key={award.id} award={award} outcome={outcome(award)} />
        ))}
      </RecordRows>
      {awards.hasNextPage && (
        <Button
          variant="ghost"
          size="sm"
          disabled={awards.isFetchingNextPage}
          onClick={() => void awards.fetchNextPage()}
        >
          {t('load-more', 'Load more')}
        </Button>
      )}
    </SettingsSection>
  );
};
