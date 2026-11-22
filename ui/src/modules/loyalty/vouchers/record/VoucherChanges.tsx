import { type Icon, IconBan, IconCheck } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import {
  Button,
  DateField,
  PanelField,
  PanelSection,
  Spinner,
  Textarea,
  useConfirm,
  useFormat,
} from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DetailRow as Row } from '~/components/DetailRow.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { endOfIsoDay, isoDayOf } from '~/lib/format.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { orpc } from '~/orpc.ts';
import { useVoucherEnd } from '@/loyalty/vouchers/gives.ts';
import type { VoucherDetail } from '@/loyalty/vouchers/labels.ts';
import { VOUCHER_KEYS } from './voucherRecord.ts';

// What a member who gives vouchers changes on one by hand: its end moved later, marked used
// outside sales, or cancelled. Each shows only while the voucher allows it, as the API checks
// (`api/src/modules/loyalty/vouchers/lifecycle.ts`).

/** Unused and on no open sale: only then can it be cancelled or marked used. */
const unused = (voucher: VoucherDetail) =>
  voucher.status === 'new' && voucher.uses.every((use) => use.redeemedAt !== null);

/**
 * When it stops working. While it still runs (unused or on an open sale) and has an end, the
 * member picks a later day in place, as core edits a date, and agrees, since an end never moves
 * back. The day is its local midnight, as the campaign's dates are.
 */
export const EndField = ({ voucher }: { voucher: VoucherDetail }) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const format = useFormat();
  const { confirm } = useConfirm();
  const { day, soon } = useVoucherEnd()(voucher);
  const label = t('voucher-expires', 'Expires');

  const extend = useMutation(
    orpc.vouchers.extend.mutationOptions(useMutationHandlers(VOUCHER_KEYS)),
  );

  const running = voucher.status === 'new' || voucher.status === 'held';

  if (!me.can('voucher.issue') || !running || !voucher.expiresAt) {
    return (
      <Row icon={FIELD_ICONS.closeDate} label={label}>
        {soon ? `${day} · ${soon}` : day}
      </Row>
    );
  }

  const moveTo = (endsAt: Date) =>
    void confirm({
      message: t('voucher-extend-confirm', 'Extend this voucher to {{date}}?', {
        date: format.date(endsAt),
      }),
      options: {
        description: t('voucher-extend-hint', 'A voucher’s end only ever moves later.'),
      },
    }).then(() => extend.mutate({ id: voucher.id, endsAt }));

  return (
    <PanelField icon={FIELD_ICONS.closeDate} label={label}>
      <DateField
        variant="field"
        aria-label={label}
        disabled={extend.isPending}
        value={isoDayOf(voucher.expiresAt)}
        placeholder="YYYY/MM/DD"
        onSave={(next) => {
          const endsAt = endOfIsoDay(next);

          if (endsAt) moveTo(endsAt);
        }}
      >
        {soon && <span className="order-last flex-none text-warning-text">{soon}</span>}
      </DateField>
    </PanelField>
  );
};

/** A note the change needs and the button that sends it, as freezing an account asks why. */
const NoteSection = ({
  title,
  label,
  icon: ActionIcon,
  destructive,
  pending,
  onSend,
}: {
  title: string;
  label: string;
  icon: Icon;
  destructive?: boolean;
  pending: boolean;
  onSend: (note: string) => void;
}) => {
  const [note, setNote] = useState('');

  return (
    <PanelSection title={title}>
      <form
        className="flex flex-col gap-2 px-2 pb-2"
        onSubmit={(event) => {
          event.preventDefault();
          onSend(note.trim());
        }}
      >
        <Textarea
          aria-label={label}
          placeholder={label}
          rows={2}
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        <Button
          type="submit"
          size="sm"
          variant="secondary"
          tone={destructive ? 'destructive' : undefined}
          className="self-start"
          disabled={!note.trim() || pending}
        >
          {pending ? <Spinner size="sm" /> : <ActionIcon />}
          {title}
        </Button>
      </form>
    </PanelSection>
  );
};

/**
 * Marking an unused voucher used outside sales, saying where (not once sales took some of a
 * bonus voucher's units), and cancelling it, saying why.
 */
export const ChangeSections = ({ voucher }: { voucher: VoucherDetail }) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const handlers = useMutationHandlers(VOUCHER_KEYS);
  const markUsed = useMutation(orpc.vouchers.markUsed.mutationOptions(handlers));
  const cancel = useMutation(orpc.vouchers.cancel.mutationOptions(handlers));

  if (!me.can('voucher.issue') || !unused(voucher)) return null;

  return (
    <>
      {voucher.bonusUsed === 0 && (
        <NoteSection
          title={t('voucher-mark-used', 'Mark used')}
          label={t('voucher-used-where', 'Where it was used')}
          icon={IconCheck}
          pending={markUsed.isPending}
          onSend={(note) => markUsed.mutate({ id: voucher.id, note })}
        />
      )}
      <NoteSection
        title={t('voucher-cancel', 'Cancel voucher')}
        label={t('voucher-cancel-why', 'Why cancel it')}
        icon={IconBan}
        destructive
        pending={cancel.isPending}
        onSend={(reason) => cancel.mutate({ id: voucher.id, reason })}
      />
    </>
  );
};
