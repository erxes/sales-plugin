import { PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useDates } from '~/lib/format.ts';
import { nameOf, useMembers } from '~/lib/people.ts';
import {
  useVoucherLabels,
  type VoucherDetail,
  type VoucherHistoryRow,
} from '@/loyalty/vouchers/labels.ts';
import { SaleLink } from './SaleLink.tsx';

/** How another plugin's call names itself as the one who took a step. */
const PLUGIN_BY = 'plugin:';

/** Who took each step: a member by name, or the plugin that called. */
const useBy = (rows: VoucherHistoryRow[]) => {
  const members = useMembers(
    rows.map((row) => (row.createdBy.startsWith(PLUGIN_BY) ? null : row.createdBy)),
  );

  return (row: VoucherHistoryRow) =>
    row.createdBy.startsWith(PLUGIN_BY)
      ? row.createdBy.slice(PLUGIN_BY.length)
      : nameOf(members.get(row.createdBy)) || row.createdBy;
};

/** A step in words; an extension names the new end, which its note holds as an ISO date. */
const useStepWords = () => {
  const { t } = useTranslation('sales');
  const labels = useVoucherLabels();
  const dates = useDates();

  return (row: VoucherHistoryRow) => {
    if (row.action !== 'extended') return { title: labels.action[row.action], note: row.note };

    const end = new Date(row.note);

    return {
      title: Number.isNaN(end.getTime())
        ? labels.action.extended
        : t('voucher-extended-to', 'Extended to {{date}}', { date: dates.date(end) }),
      note: '',
    };
  };
};

/** What happened to the voucher, oldest first: each step, the sale it was on, the note, who and when. */
export const HistorySection = ({ voucher }: { voucher: VoucherDetail }) => {
  const { t } = useTranslation('sales');
  const dates = useDates();
  const by = useBy(voucher.history);
  const wordsOf = useStepWords();

  return (
    <PanelSection title={t('voucher-history', 'History')}>
      <ol className="ml-3 flex flex-col gap-3 border-l py-1 pl-3">
        {voucher.history.map((row) => {
          const words = wordsOf(row);

          return (
            <li key={row.id} className="flex flex-col items-start gap-0.5 text-xs">
              <span className="font-medium">{words.title}</span>
              {words.note && <span className="break-words">{words.note}</span>}
              {row.targetType && row.targetId && (
                <SaleLink sale={{ targetType: row.targetType, targetId: row.targetId }} />
              )}
              <span className="text-muted-foreground">
                {[by(row), dates.dateTime(row.createdAt)].filter(Boolean).join(' · ')}
              </span>
            </li>
          );
        })}
      </ol>
    </PanelSection>
  );
};
