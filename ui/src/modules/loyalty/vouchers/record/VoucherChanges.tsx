import { useMutation } from '@tanstack/react-query';
import {
  Button,
  DateField,
  PanelField,
  PanelFormRow,
  RecordActionForm,
  RecordNextStep,
  Textarea,
  useConfirm,
  useFormat,
} from 'erxes-ui';
import { useId, useState } from 'react';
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
        placeholder={t('set-date', 'Set date')}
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

type Change = 'use' | 'cancel';

/** The note a change needs: where the voucher was used, or why it is cancelled. */
const ChangeForm = ({
  voucher,
  change,
  onDone,
}: {
  voucher: VoucherDetail;
  change: Change;
  onDone: () => void;
}) => {
  const { t } = useTranslation('sales');
  const id = useId();
  const handlers = useMutationHandlers(VOUCHER_KEYS, onDone);
  const markUsed = useMutation(orpc.vouchers.markUsed.mutationOptions(handlers));
  const cancel = useMutation(orpc.vouchers.cancel.mutationOptions(handlers));
  const [note, setNote] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const cancels = change === 'cancel';
  const missing = submitted && !note.trim();

  return (
    <RecordActionForm
      title={cancels ? t('voucher-cancel', 'Cancel voucher') : t('voucher-mark-used', 'Mark used')}
      destructive={cancels}
      saving={markUsed.isPending || cancel.isPending}
      onCancel={onDone}
      onSubmit={() => {
        const text = note.trim();

        setSubmitted(true);

        if (!text) return;

        if (cancels) cancel.mutate({ id: voucher.id, reason: text });
        else markUsed.mutate({ id: voucher.id, note: text });
      }}
    >
      <PanelFormRow
        label={
          cancels
            ? t('voucher-cancel-why', 'Why cancel it')
            : t('voucher-used-where', 'Where it was used')
        }
        required
        htmlFor={id}
        error={missing ? t('voucher-note-needed', 'Write a few words') : undefined}
      >
        <Textarea
          id={id}
          rows={2}
          maxLength={500}
          aria-invalid={missing}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </PanelFormRow>
    </RecordActionForm>
  );
};

/**
 * What a member who gives vouchers can do with an unused one: mark it used outside sales (not once
 * sales took some of a bonus voucher's units), or cancel it. Either asks for a note in place.
 */
export const VoucherNext = ({ voucher }: { voucher: VoucherDetail }) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const [change, setChange] = useState<Change | null>(null);

  if (!me.can('voucher.issue') || !unused(voucher)) return null;

  if (change) {
    return <ChangeForm voucher={voucher} change={change} onDone={() => setChange(null)} />;
  }

  return (
    <RecordNextStep text={t('voucher-used-elsewhere', 'Used somewhere outside a sale?')}>
      {voucher.bonusUsed === 0 && (
        <Button size="lg" onClick={() => setChange('use')}>
          {t('voucher-mark-used', 'Mark used')}
        </Button>
      )}
      <Button size="lg" variant="outline" onClick={() => setChange('cancel')}>
        {t('voucher-cancel', 'Cancel voucher')}
      </Button>
    </RecordNextStep>
  );
};
