import type { Product } from '@erxes/core-contract';
import { IconMinus, IconPlus } from '@tabler/icons-react';
import {
  Badge,
  Button,
  Checkbox,
  fromAmountInput,
  Input,
  NumberField,
  PopoverScoped,
  RecordTableInlineCell,
  TextOverflowTooltip,
  toast,
  toAmountInput,
  useFormat,
} from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DealLine } from '~/lib/types.ts';
import { discountChange, discountText, grossOf, type LineChange, lowerPrice } from './lineDraft.ts';

/** An amount in its currency's main unit, without the currency: 800000 MNT → "8,000". */
export const useAmount = () => {
  const format = useFormat();

  return (amount: number, currency: string) =>
    format.number(Number(toAmountInput(amount, currency)));
};

/** What each editable cell is given besides the line. */
export interface CellProps {
  line: DealLine;
  disabled: boolean;
  onChange: (change: LineChange) => void;
}

/** Goods or service, as a letter badge before the name, as the old deal sheet had it. */
const KindBadge = ({ kind }: { kind: Product['kind'] }) => {
  const { t } = useTranslation('sales');

  return (
    <Badge variant={kind === 'service' ? 'info' : 'secondary'} size="sm">
      <span aria-hidden="true">
        {kind === 'service' ? t('service-letter', 'S') : t('goods-letter', 'G')}
      </span>
      <span className="sr-only">
        {kind === 'service' ? t('service', 'Service') : t('goods', 'Goods')}
      </span>
    </Badge>
  );
};

/**
 * The line's kind, name and code, with what pricing plans took off, and what needs a look: a
 * product on the deal more than once, or a used service no one is assigned to. The kind's letter
 * stays off when a Type column says it.
 */
export const LineNameCell = ({
  line,
  product,
  repeated,
  showKind = true,
}: {
  line: DealLine;
  product: Product | undefined;
  repeated: boolean;
  showKind?: boolean;
}) => {
  const { t } = useTranslation('sales');
  const gross = grossOf(line);
  const planPercent = gross > 0 ? Math.round((line.pricingDiscount * 1000) / gross) / 10 : 0;

  return (
    <RecordTableInlineCell>
      <span className="flex min-w-0 items-center gap-1.5">
        {product && showKind && <KindBadge kind={product.kind} />}
        <span className="flex min-w-0 flex-col">
          <span className="flex min-w-0 items-center gap-1.5">
            <TextOverflowTooltip value={line.name} />
            {line.bonus && (
              <Badge variant="success" size="sm">
                {t('bonus', 'Bonus')}
              </Badge>
            )}
            {planPercent > 0 && (
              <Badge variant="success" size="sm">
                −{planPercent}%
              </Badge>
            )}
          </span>
          {product?.code && (
            <span className="truncate font-mono text-xs text-muted-foreground">{product.code}</span>
          )}
        </span>
        {repeated && (
          <Badge variant="warning" size="sm">
            {t('line-repeated', 'Twice')}
          </Badge>
        )}
        {product?.kind === 'service' && line.used && !line.assignedUserId && (
          <Badge variant="warning" size="sm">
            {t('line-unassigned', 'No one assigned')}
          </Badge>
        )}
      </span>
    </RecordTableInlineCell>
  );
};

export const UsedCell = ({ line, disabled, onChange }: CellProps) => {
  const { t } = useTranslation('sales');

  return (
    <RecordTableInlineCell className="justify-center">
      <Checkbox
        checked={line.used}
        disabled={disabled}
        aria-label={t('used-of', '{{name}} is used', { name: line.name })}
        onCheckedChange={(used) => onChange({ used })}
      />
    </RecordTableInlineCell>
  );
};

/** − quantity +, the middle typed in place. */
export const QuantityCell = ({ line, disabled, onChange }: CellProps) => {
  const { t } = useTranslation('sales');
  const format = useFormat();

  if (disabled) {
    return (
      <RecordTableInlineCell className="justify-center">
        {format.number(line.quantity)}
      </RecordTableInlineCell>
    );
  }

  return (
    <RecordTableInlineCell>
      <span className="flex w-full items-center">
        <Button
          variant="ghost"
          size="icon"
          className="size-6 shrink-0"
          aria-label={t('less-of', 'One less {{name}}', { name: line.name })}
          disabled={line.quantity <= 1}
          onClick={() => onChange({ quantity: Math.max(1, line.quantity - 1) })}
        >
          <IconMinus />
        </Button>
        <NumberField
          scope={`sales-deal-line.${line.id}.quantity`}
          value={line.quantity}
          formatValue={String}
          aria-label={t('quantity-value-of', '{{value}}, quantity of {{name}}', {
            value: String(line.quantity),
            name: line.name,
          })}
          className="min-w-0 flex-1 justify-center"
          onSave={(quantity) => {
            if (quantity > 0) {
              onChange({ quantity });

              return;
            }

            toast({
              variant: 'destructive',
              title: t('quantity-above-zero', 'Enter a quantity above 0'),
            });
          }}
        />
        <Button
          variant="ghost"
          size="icon"
          className="size-6 shrink-0"
          aria-label={t('more-of', 'One more {{name}}', { name: line.name })}
          onClick={() => onChange({ quantity: line.quantity + 1 })}
        >
          <IconPlus />
        </Button>
      </span>
    </RecordTableInlineCell>
  );
};

/**
 * The unit price. A member who may change prices sets it; anyone else typing a lower one gives
 * the difference as their discount, as the old deal sheet did, and may not raise it.
 */
export const PriceCell = ({
  line,
  disabled,
  canChangePrices,
  onChange,
}: CellProps & { canChangePrices: boolean }) => {
  const { t } = useTranslation('sales');
  const amount = useAmount();

  if (disabled) {
    return (
      <RecordTableInlineCell className="justify-end">
        {amount(line.unitPrice, line.currency)}
      </RecordTableInlineCell>
    );
  }

  return (
    <NumberField
      scope={`sales-deal-line.${line.id}.price`}
      value={Number(toAmountInput(line.unitPrice, line.currency))}
      formatValue={() => amount(line.unitPrice, line.currency)}
      aria-label={t('unit-price-value-of', '{{value}}, unit price of {{name}}', {
        value: amount(line.unitPrice, line.currency),
        name: line.name,
      })}
      className="justify-end"
      onSave={(typed) => {
        const unitPrice = fromAmountInput(String(typed), line.currency);
        const change = canChangePrices ? { unitPrice } : lowerPrice(line, unitPrice);

        if (change) {
          onChange(change);

          return;
        }

        toast({
          variant: 'destructive',
          title: t('price-not-raised', 'Price not raised'),
          description: t(
            'price-raise-needs-permission',
            'Only a member who may change prices can raise it. A lower price becomes your discount.',
          ),
        });
      }}
    />
  );
};

/** The member's own discount, typed as a percent ("10%") or an amount, edited in place. */
export const DiscountCell = ({ line, disabled, onChange }: CellProps) => {
  const { t } = useTranslation('sales');
  const amount = useAmount();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');

  const shown =
    line.discountPercent > 0
      ? `${String(line.discountPercent)}%`
      : line.manualDiscount > 0
        ? amount(line.manualDiscount, line.currency)
        : '—';

  if (disabled) {
    return <RecordTableInlineCell className="justify-end">{shown}</RecordTableInlineCell>;
  }

  // Enter, or closing the box after typing, saves; Escape drops the edit.
  const commit = () => {
    const change = discountChange(draft, line.currency);

    if (change && draft.trim() !== discountText(line)) onChange(change);
  };

  return (
    <PopoverScoped
      scope={`sales-deal-line.${line.id}.discount`}
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft(discountText(line));
        else commit();

        setOpen(next);
      }}
    >
      <RecordTableInlineCell.Trigger
        className="justify-end"
        aria-label={t('discount-value-of', '{{value}}, discount on {{name}}', {
          value: shown,
          name: line.name,
        })}
      >
        <TextOverflowTooltip value={shown} />
      </RecordTableInlineCell.Trigger>
      <RecordTableInlineCell.Content
        render={
          <form
            onSubmit={(event) => {
              event.preventDefault();
              commit();
              setOpen(false);
            }}
          />
        }
      >
        <Input
          value={draft}
          placeholder={t('discount-hint', '10% or an amount')}
          aria-label={t('discount-of', 'Discount on {{name}}', { name: line.name })}
          aria-invalid={discountChange(draft, line.currency) === null}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;

            event.stopPropagation();
            setDraft(discountText(line));
            setOpen(false);
          }}
        />
      </RecordTableInlineCell.Content>
    </PopoverScoped>
  );
};
