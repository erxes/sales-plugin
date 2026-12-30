import type { Product } from '@erxes/core-contract';
import { IconDiscount } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DealLine } from '~/lib/types.ts';
import { DiscountCell, LineNameCell, PriceCell, QuantityCell, UsedCell } from './lineCells.tsx';
import type { LineChange } from './lineDraft.ts';
import { MoneyCell } from './lineExtraCells.tsx';
import { type LineActions, LineMenu } from './LineMenu.tsx';

/** Narrower than this, the tab lists its lines instead of the table: core's side panel. */
const NARROW_WIDTH = 640;

/** Whether the element the ref is on is narrower than the table needs; watched as it resizes. */
export const useNarrow = () => {
  const [narrow, setNarrow] = useState(false);

  const ref = (element: HTMLElement | null) => {
    if (!element) return;

    const observer = new ResizeObserver(([entry]) => {
      if (entry) setNarrow(entry.contentRect.width < NARROW_WIDTH);
    });

    observer.observe(element);

    return () => observer.disconnect();
  };

  return { ref, narrow };
};

interface LineListProps {
  lines: DealLine[];
  products: Map<string, Product>;
  /** Products on more than one line. */
  repeated: Set<string>;
  disabled: boolean;
  canChangePrices: boolean;
  actions: LineActions;
  change: (line: DealLine, change: LineChange) => void;
}

/**
 * One line in two rows: its menu, used, name and amount; under them − quantity +, × the unit
 * price and the member's discount, each edited in place as in the table.
 */
const LineItem = ({
  line,
  product,
  repeated,
  disabled,
  canChangePrices,
  actions,
  change,
}: Omit<LineListProps, 'lines' | 'products' | 'repeated'> & {
  line: DealLine;
  product: Product | undefined;
  repeated: boolean;
}) => {
  const cell = {
    line,
    disabled: disabled || line.bonus,
    onChange: (next: LineChange) => change(line, next),
  };

  return (
    <li className="flex flex-col border-b py-1 last:border-b-0">
      <div className="flex items-center">
        <div className="w-8 shrink-0">
          {!cell.disabled && <LineMenu line={line} actions={actions} />}
        </div>
        <div className="w-8 shrink-0">
          <UsedCell {...cell} />
        </div>
        <div className="min-w-0 flex-1">
          <LineNameCell line={line} product={product} repeated={repeated} />
        </div>
        <div className="w-28 shrink-0">
          <MoneyCell value={line.amount} currency={line.currency} strong />
        </div>
      </div>
      <div className="flex items-center pl-8 text-muted-foreground">
        <div className="w-28 shrink-0">
          <QuantityCell {...cell} />
        </div>
        <span aria-hidden="true">×</span>
        <div className="w-24 shrink-0">
          <PriceCell {...cell} canChangePrices={canChangePrices} />
        </div>
        <IconDiscount aria-hidden="true" className="size-4 shrink-0" />
        <div className="w-24 shrink-0">
          <DiscountCell {...cell} />
        </div>
      </div>
    </li>
  );
};

/**
 * The lines in a narrow panel, as the old deal sheet showed them there: a list instead of the
 * table, with "All columns" switching back to the table for the rest.
 */
export const LineList = ({ lines, products, repeated, ...props }: LineListProps) => {
  const { t } = useTranslation('sales');

  return (
    <ul
      aria-label={t('products-services', 'Products & services')}
      className="mx-4 rounded-md border"
    >
      {lines.map((line) => (
        <LineItem
          key={line.id}
          line={line}
          product={line.productId ? products.get(line.productId) : undefined}
          repeated={Boolean(line.productId && repeated.has(line.productId))}
          {...props}
        />
      ))}
    </ul>
  );
};
