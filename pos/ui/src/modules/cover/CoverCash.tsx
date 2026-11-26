import { BanknoteIcon, SigmaIcon } from 'lucide-react';
import { formatNum } from '@/lib/money';
import { cn } from '@/lib/utils';
import { PanelField } from '@/modules/record-side-panel/PanelField';
import { PanelSection } from '@/modules/record-side-panel/PanelSection';
import { cashTotal, type Counting, NOTES } from './coverDetails';
import { AmountInput } from './coverUi';

/** The cash by notes: how many of each, what they come to, and the total counted. */
export const CoverCash = ({
  counts,
  onCounts,
}: {
  counts: Counting['counts'];
  onCounts: (counts: Counting['counts']) => void;
}) => (
  <PanelSection title="Бэлэн мөнгө" nested>
    {NOTES.map((note) => {
      const count = counts[note] ?? 0;

      return (
        <PanelField key={note} icon={BanknoteIcon} label={formatNum(note)} bare>
          <div className="flex min-w-0 items-center gap-2">
            <AmountInput
              whole
              label={`${formatNum(note)} дэвсгэртийн тоо`}
              value={count}
              onChange={(next) => onCounts({ ...counts, [note]: next })}
              className="w-20 flex-none text-xs"
            />
            <span
              className={cn(
                'ml-auto truncate pr-2 text-xs tabular-nums',
                count ? 'font-medium' : 'text-zinc-400',
              )}
            >
              {formatNum(count * note)}
            </span>
          </div>
        </PanelField>
      );
    })}
    <PanelField icon={SigmaIcon} label="Нийт тоолсон">
      <span className="ml-auto font-semibold tabular-nums">{formatNum(cashTotal(counts))}</span>
    </PanelField>
  </PanelSection>
);
