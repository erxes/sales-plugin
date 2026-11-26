import { BanknoteIcon, CalculatorIcon, CreditCardIcon, ScaleIcon, SigmaIcon } from 'lucide-react';
import { formatNum } from '@/lib/money';
import { PanelField } from '@/modules/record-side-panel/PanelField';
import { PanelSection } from '@/modules/record-side-panel/PanelSection';
import type { PaymentRow } from './coverDetails';
import { Difference } from './coverUi';

/** What was sold against what was counted: in all, then by each payment type. */
export const CoverTotals = ({ rows }: { rows: PaymentRow[] }) => {
  const system = rows.reduce((sum, row) => sum + row.system, 0);
  const counted = rows.reduce((sum, row) => sum + row.counted, 0);

  return (
    <>
      <PanelSection title="Нийт" nested>
        <PanelField icon={SigmaIcon} label="Систем">
          <span className="tabular-nums">{formatNum(system)}</span>
        </PanelField>
        <PanelField icon={CalculatorIcon} label="Тоолсон">
          <span className="tabular-nums">{formatNum(counted)}</span>
        </PanelField>
        <PanelField icon={ScaleIcon} label="Зөрүү">
          <Difference value={system - counted} />
        </PanelField>
      </PanelSection>
      <PanelSection title="Төлбөр бүрээр" nested>
        {rows.map((row) => (
          <PanelField
            key={row.type}
            icon={row.type === 'cash' ? BanknoteIcon : CreditCardIcon}
            label={row.title}
          >
            <span className="flex w-full items-baseline justify-between gap-2">
              <span className="truncate tabular-nums text-muted-foreground">
                {formatNum(row.counted)} / {formatNum(row.system)}
              </span>
              <Difference
                value={row.system - row.counted}
                pending={!row.counted && Boolean(row.system)}
              />
            </span>
          </PanelField>
        ))}
      </PanelSection>
    </>
  );
};
