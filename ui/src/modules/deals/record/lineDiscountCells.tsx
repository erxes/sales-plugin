import { fromAmountInput, NumberField, RecordTableInlineCell, toAmountInput } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type CellProps, useAmount } from './lineCells.tsx';
import { grossOf } from './lineDraft.ts';

// "All columns" splits the member's own discount in two, as the old deal sheet had it: a percent
// and an amount, each typed in place. Either one sets the other.

/** The member's own discount as a percent of the line: what they typed, or an amount's share. */
const percentOf = (line: CellProps['line']) => {
  if (line.discountPercent > 0) return line.discountPercent;

  const gross = grossOf(line);

  return gross > 0 ? Math.round((line.manualDiscount * 1000) / gross) / 10 : 0;
};

const percentText = (percent: number) => (percent > 0 ? `${String(percent)}%` : '—');

export const DiscountPercentCell = ({ line, disabled, onChange }: CellProps) => {
  const { t } = useTranslation('sales');
  const percent = percentOf(line);

  if (disabled) {
    return (
      <RecordTableInlineCell className="justify-end">{percentText(percent)}</RecordTableInlineCell>
    );
  }

  return (
    <NumberField
      scope={`sales-deal-line.${line.id}.discount-percent`}
      value={percent}
      formatValue={percentText}
      aria-label={t('discount-percent-value-of', '{{value}}, discount % on {{name}}', {
        value: percentText(percent),
        name: line.name,
      })}
      className="justify-end"
      onSave={(discountPercent) => {
        if (discountPercent >= 0 && discountPercent <= 100) {
          onChange({ discountPercent, manualDiscount: 0 });
        }
      }}
    />
  );
};

/** The member's own discount as an amount; a percent they typed shows what it takes off. */
export const DiscountAmountCell = ({ line, disabled, onChange }: CellProps) => {
  const { t } = useTranslation('sales');
  const amount = useAmount();
  const shown = line.manualDiscount > 0 ? amount(line.manualDiscount, line.currency) : '—';

  if (disabled) {
    return <RecordTableInlineCell className="justify-end">{shown}</RecordTableInlineCell>;
  }

  return (
    <NumberField
      scope={`sales-deal-line.${line.id}.discount-amount`}
      value={Number(toAmountInput(line.manualDiscount, line.currency))}
      formatValue={() => shown}
      aria-label={t('discount-amount-value-of', '{{value}}, discount amount on {{name}}', {
        value: shown,
        name: line.name,
      })}
      className="justify-end"
      onSave={(typed) => {
        const manualDiscount = fromAmountInput(String(typed), line.currency);

        if (manualDiscount >= 0 && manualDiscount <= grossOf(line)) {
          onChange({ discountPercent: 0, manualDiscount });
        }
      }}
    />
  );
};
