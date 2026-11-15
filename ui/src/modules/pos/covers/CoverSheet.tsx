import { IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Badge, Button, Label, Sheet, Spinner, Textarea, useConfirm } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DetailRow as Row } from '~/components/DetailRow.tsx';
import { ErrorState, Loading } from '~/components/States.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates } from '~/lib/format.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { nameOf, useMembers } from '~/lib/people.ts';
import type { PaymentType, PosCover } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { useCoverStatusLabels } from '@/pos/labels.ts';
import { CoverDetails } from './CoverDetails.tsx';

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
      <Label htmlFor="cover-note">{t('note', 'Note')}</Label>
      <Textarea
        id="cover-note"
        rows={3}
        maxLength={2000}
        disabled={disabled}
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      {!disabled && (
        <Button
          type="submit"
          size="sm"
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

const Body = ({
  cover,
  paymentTypes,
  onClose,
}: {
  cover: PosCover;
  paymentTypes: PaymentType[];
  onClose: () => void;
}) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const { confirm } = useConfirm();
  const statuses = useCoverStatusLabels();
  const cashiers = useMembers([cover.userId]);
  const dates = useDates();
  const canManage = me.can('pos_cover.manage');

  const remove = useMutation(
    orpc.posCovers.remove.mutationOptions(useMutationHandlers([orpc.posCovers.key()], onClose)),
  );

  return (
    <>
      <Sheet.Header>
        <Sheet.Title>
          <span className="flex items-center gap-2">
            {t('cover-of', 'Cover {{date}}', { date: dates.dateTime(cover.endAt) })}
            <Badge variant="secondary">{statuses[cover.status]}</Badge>
          </span>
        </Sheet.Title>
        <Sheet.Description className="sr-only">{cover.posName}</Sheet.Description>
        {canManage && (
          <Button
            variant="destructive"
            size="sm"
            onClick={() =>
              void confirm({
                message: t(
                  'remove-cover-confirm',
                  'Delete this cover? The POS app may send it again.',
                ),
              }).then(() => remove.mutate({ id: cover.id }))
            }
          >
            <IconTrash className="size-4" />
            {t('delete', 'Delete')}
          </Button>
        )}
        <Sheet.Close />
      </Sheet.Header>
      <Sheet.Content className="min-h-0 overflow-y-auto">
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-1">
            <Row icon={FIELD_ICONS.date} label={t('shift-start', 'Shift start')}>
              {dates.dateTime(cover.beginAt)}
            </Row>
            <Row icon={FIELD_ICONS.closeDate} label={t('shift-end', 'Shift end')}>
              {dates.dateTime(cover.endAt)}
            </Row>
            <Row icon={FIELD_ICONS.cashier} label={t('cashier', 'Cashier')}>
              {nameOf(cover.userId ? cashiers.get(cover.userId) : undefined)}
            </Row>
            {cover.description && (
              <Row icon={FIELD_ICONS.description} label={t('description', 'Description')}>
                {cover.description}
              </Row>
            )}
          </div>
          <CoverDetails cover={cover} paymentTypes={paymentTypes} />
          <Note key={cover.updatedAt.toString()} cover={cover} disabled={!canManage} />
        </div>
      </Sheet.Content>
    </>
  );
};

/** The cover opened from the list (`?cover=<id>`). */
export const CoverSheet = ({
  id,
  paymentTypes,
  onClose,
}: {
  id: string;
  paymentTypes: PaymentType[];
  onClose: () => void;
}) => {
  const cover = useQuery(orpc.posCovers.get.queryOptions({ input: { id } }));

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <Sheet.View size="lg">
        {cover.error && <ErrorState error={cover.error} retry={() => void cover.refetch()} />}
        {cover.isPending && <Loading />}
        {cover.data && <Body cover={cover.data} paymentTypes={paymentTypes} onClose={onClose} />}
      </Sheet.View>
    </Sheet>
  );
};
