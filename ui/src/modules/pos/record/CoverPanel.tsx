import { IconDots, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Badge,
  Button,
  DropdownMenu,
  PanelSection,
  RecordFacts,
  Skeleton,
  Spinner,
  Textarea,
  type TRecordSlotProps,
  useConfirm,
  useRecordPanel,
} from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DetailRow as Row } from '~/components/DetailRow.tsx';
import { Member } from '~/components/Member.tsx';
import { ErrorState } from '~/components/States.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates } from '~/lib/format.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers, useRemoveHandlers } from '~/lib/mutations.ts';
import type { PosCover } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { CoverDetails } from '@/pos/covers/CoverDetails.tsx';
import { coverTotals } from '@/pos/covers/coverTotals.ts';
import { useCoverStatusLabels } from '@/pos/labels.ts';
import { useOrgMoney } from '@/pos/reports/useOrgMoney.ts';
import { useCover } from './posRecords.ts';

/** The heading: when the shift it closes ended. */
export const CoverTitle = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('sales');
  const dates = useDates();
  const cover = useCover(contentId);

  if (cover.isPending) return <Skeleton className="h-6 w-40" />;

  if (!cover.data) return cover.error?.message;

  return t('cover-of', 'Cover {{date}}', { date: dates.dateTime(cover.data.endAt) });
};

/** Under it: the cover's status, its POS and who cashed up, whose card opens. */
export const CoverSubtitle = ({ contentId }: TRecordSlotProps) => {
  const statuses = useCoverStatusLabels();
  const { data: cover } = useCover(contentId);

  if (!cover) return null;

  return (
    <>
      <Badge variant="secondary">{statuses[cover.status]}</Badge>
      <span className="truncate text-muted-foreground">{cover.posName}</span>
      {cover.userId && <Member id={cover.userId} />}
    </>
  );
};

/** What the orders say, what the cashier counted, and what is missing or over. */
export const CoverSummary = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('sales');
  const money = useOrgMoney();
  const { data: cover } = useCover(contentId);

  if (!cover) return null;

  const { expected, counted, difference } = coverTotals(cover);

  return (
    <RecordFacts
      facts={[
        { label: t('expected', 'Expected'), value: money(expected) },
        { label: t('counted', 'Counted'), value: money(counted) },
        {
          label: t('difference', 'Difference'),
          value: money(difference),
          tone: difference === 0 ? undefined : 'destructive',
        },
      ]}
    />
  );
};

/**
 * The header's menu: delete, for members who manage covers. A deleted cover goes back to its
 * till (the POS hub opens it again), as the old POS sent one back to be corrected.
 */
export const CoverActions = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const { confirm } = useConfirm();

  const panel = useRecordPanel();

  // Deleted, the cover leaves the panel (or its own page).
  const remove = useMutation(
    orpc.posCovers.remove.mutationOptions(
      useRemoveHandlers([orpc.posCovers.key()], () => panel?.dismiss()),
    ),
  );

  if (!me.can('pos_cover.manage')) return null;

  return (
    <DropdownMenu>
      <DropdownMenu.Trigger
        render={
          <Button variant="ghost" size="icon" aria-label={t('cover-actions', 'Cover actions')} />
        }
      >
        <IconDots />
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end">
        <DropdownMenu.Item
          variant="destructive"
          onClick={() =>
            void confirm({
              message: t(
                'send-cover-back-confirm',
                'Delete this cover? It goes back to its till, for the cashier to correct and confirm again.',
              ),
            }).then(() => remove.mutate({ id: contentId }))
          }
        >
          <IconTrash />
          {t('delete', 'Delete')}
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};

/** The office's note, which the POS app never overwrites. */
const Note = ({ cover, disabled }: { cover: PosCover; disabled: boolean }) => {
  const { t } = useTranslation('sales');
  const [note, setNote] = useState(cover.note ?? '');

  const save = useMutation(
    orpc.posCovers.update.mutationOptions(useMutationHandlers([orpc.posCovers.key()])),
  );

  const changed = note.trim() !== (cover.note ?? '');

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate({ id: cover.id, note: note.trim() || null });
      }}
    >
      <Textarea
        aria-label={t('note', 'Note')}
        rows={3}
        maxLength={2000}
        disabled={disabled}
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      {!disabled && (
        <Button
          type="submit"
          size="lg"
          className="self-start"
          disabled={!changed || save.isPending}
        >
          {save.isPending && <Spinner size="sm" />}
          {t('save-note', 'Save note')}
        </Button>
      )}
    </form>
  );
};

const Shift = ({ cover }: { cover: PosCover }) => {
  const { t } = useTranslation('sales');
  const dates = useDates();

  return (
    <>
      <Row icon={FIELD_ICONS.date} label={t('shift-start', 'Shift start')}>
        {dates.dateTime(cover.beginAt)}
      </Row>
      <Row icon={FIELD_ICONS.closeDate} label={t('shift-end', 'Shift end')}>
        {dates.dateTime(cover.endAt)}
      </Row>
      <Row icon={FIELD_ICONS.description} label={t('description', 'Description')}>
        {cover.description}
      </Row>
      <Row icon={FIELD_ICONS.date} label={t('created-at', 'Created')}>
        {dates.dateTime(cover.createdAt)}
      </Row>
      <Row icon={FIELD_ICONS.date} label={t('updated-at', 'Updated')}>
        {dates.dateTime(cover.updatedAt)}
      </Row>
    </>
  );
};

/** The Detail tab: what the cashier counted, the shift, and the office's note. */
export const CoverDetail = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const cover = useCover(contentId);

  const pos = useQuery({
    ...orpc.pos.get.queryOptions({ input: { id: cover.data?.posId ?? '' } }),
    enabled: Boolean(cover.data),
  });

  if (cover.error) return <ErrorState error={cover.error} retry={() => void cover.refetch()} />;

  if (!cover.data) return <Spinner area="lg" />;

  return (
    <>
      <CoverDetails cover={cover.data} paymentTypes={pos.data?.paymentTypes ?? []} />
      <PanelSection title={t('shift', 'Shift')}>
        <Shift cover={cover.data} />
      </PanelSection>
      <PanelSection title={t('note', 'Note')}>
        <Note
          key={cover.data.updatedAt.toString()}
          cover={cover.data}
          disabled={!me.can('pos_cover.manage')}
        />
      </PanelSection>
    </>
  );
};
