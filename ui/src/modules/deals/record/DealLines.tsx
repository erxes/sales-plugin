import { IconTrash } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import {
  Button,
  fromAmountInput,
  InputGroup,
  Label,
  PanelSection,
  Popover,
  toAmountInput,
  useMoney,
} from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ProductPicker } from '~/components/ProductPicker.tsx';
import { TeamSelect, useTeamOptions } from '~/components/teamPickers.tsx';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { DealDetail, DealLine } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

type LineChange = {
  quantity: number;
  unitPrice: number;
  discountPercent: number;
  branchId: string | null;
};

/** The line as the API takes it back, with `change` applied. */
const lineInput = (line: DealLine, change: LineChange) => ({
  productId: line.productId,
  name: line.name,
  unit: line.unit,
  quantity: change.quantity,
  unitPrice: change.unitPrice,
  // A fixed discount the line was given stays fixed while its percent is unchanged.
  ...(line.discountPercent === 0 && line.discount > 0 && change.discountPercent === 0
    ? { discount: line.discount }
    : {}),
  discountPercent: change.discountPercent,
  taxPercent: line.taxPercent,
  vatApplied: line.vatApplied,
  used: line.used,
  assignedUserId: line.assignedUserId,
  branchId: change.branchId,
  departmentId: line.departmentId,
});

/** What the editor shows: the line's numbers as typed text, and its branch. */
type Draft = { quantity: string; price: string; discount: string; branchId: string | null };

const draftOf = (line: DealLine, currency: string): Draft => ({
  quantity: String(line.quantity),
  price: toAmountInput(line.unitPrice, currency),
  discount: String(line.discountPercent),
  branchId: line.branchId,
});

/** A number typed in the editor, or null while it is not one the line can take. */
const parse = (text: string, max = Number.POSITIVE_INFINITY) => {
  const value = Number(text);

  return text.trim() !== '' && Number.isFinite(value) && value >= 0 && value <= max ? value : null;
};

/** One number of the line: its label above, the unit inside the box, its error under it. */
const NumberBox = ({
  id,
  label,
  unit,
  value,
  error,
  onChange,
}: {
  id: string;
  label: string;
  unit?: string;
  value: string;
  error?: string;
  onChange: (text: string) => void;
}) => (
  <div className="flex min-w-0 flex-col gap-1.5">
    <Label htmlFor={id}>{label}</Label>
    <InputGroup>
      <InputGroup.Input
        id={id}
        inputMode="decimal"
        aria-invalid={Boolean(error)}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {unit && (
        <InputGroup.Addon align="end">
          <span className="text-xs text-muted-foreground">{unit}</span>
        </InputGroup.Addon>
      )}
    </InputGroup>
    {error && (
      <span role="alert" className="text-xs text-destructive-text">
        {error}
      </span>
    )}
  </div>
);

/** What each typed number is missing, if anything. */
const useLineErrors = (quantity: number | null, price: number | null, discount: number | null) => {
  const { t } = useTranslation('sales');

  return {
    quantity:
      quantity === null || quantity <= 0
        ? t('quantity-invalid', 'Enter a quantity above 0')
        : undefined,
    price: price === null ? t('price-invalid', 'Enter a price, like 12.50') : undefined,
    discount: discount === null ? t('discount-invalid', 'Enter 0 to 100') : undefined,
  };
};

/** Remove at the start; Cancel and Save at the end, as core's forms have them. */
const EditorActions = ({ onRemove }: { onRemove: () => void }) => {
  const { t } = useTranslation('sales');

  return (
    <div className="flex items-center gap-2">
      <Button type="button" variant="ghost" tone="destructive" onClick={onRemove}>
        <IconTrash />
        {t('remove', 'Remove')}
      </Button>
      <span className="flex-1" />
      <Popover.Close render={<Button type="button" variant="ghost" />}>
        {t('cancel', 'Cancel')}
      </Popover.Close>
      <Button type="submit">{t('save', 'Save')}</Button>
    </div>
  );
};

/** Quantity, price, discount and branch of one line, saved together with Save. */
const LineEditor = ({
  line,
  currency,
  onSave,
  onRemove,
}: {
  line: DealLine;
  currency: string;
  onSave: (change: LineChange) => void;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('sales');
  // A draft of the line as it was when the editor opened; Save sends it, Cancel drops it.
  const [draft, setDraft] = useState(() => draftOf(line, currency));

  const change = (field: keyof Draft) => (value: Draft[typeof field]) =>
    setDraft((current) => ({ ...current, [field]: value }));

  const { quantity, price, discount, branchId } = draft;
  const parsed = { quantity: parse(quantity), price: parse(price), discount: parse(discount, 100) };
  const errors = useLineErrors(parsed.quantity, parsed.price, parsed.discount);

  return (
    <form
      noValidate
      className="flex flex-col gap-3 p-3"
      onSubmit={(event) => {
        event.preventDefault();

        if (errors.quantity || errors.price || errors.discount) return;

        onSave({
          quantity: parsed.quantity ?? line.quantity,
          unitPrice: fromAmountInput(String(parsed.price ?? 0), currency),
          discountPercent: parsed.discount ?? 0,
          branchId,
        });
      }}
    >
      <span className="text-sm font-medium break-words">{line.name}</span>
      <div className="grid grid-cols-2 gap-3">
        <NumberBox
          id={`${line.id}-quantity`}
          label={t('quantity', 'Quantity')}
          unit={line.unit ?? undefined}
          value={quantity}
          error={errors.quantity}
          onChange={change('quantity')}
        />
        <NumberBox
          id={`${line.id}-price`}
          label={t('unit-price', 'Unit price')}
          unit={currency}
          value={price}
          error={errors.price}
          onChange={change('price')}
        />
        <NumberBox
          id={`${line.id}-discount`}
          label={t('discount', 'Discount')}
          unit="%"
          value={discount}
          error={errors.discount}
          onChange={change('discount')}
        />
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label>{t('branch', 'Branch')}</Label>
          <TeamSelect
            kind="branch"
            variant="outline"
            label={t('line-branch', 'Branch of {{name}}', { name: line.name })}
            empty={t('none', 'None')}
            value={branchId}
            onChange={change('branchId')}
          />
        </div>
      </div>
      <EditorActions onRemove={onRemove} />
    </form>
  );
};

/** One product: its name, how it is priced, and its amount; a click edits it. */
const LineRow = ({
  line,
  currency,
  disabled,
  onSave,
  onRemove,
}: {
  line: DealLine;
  currency: string;
  disabled: boolean;
  onSave: (change: LineChange) => void;
  onRemove: () => void;
}) => {
  const title = useTranslation('sales').t('edit-line', 'Edit {{name}}', { name: line.name });
  const money = useMoney();
  const branches = useTeamOptions('branch');
  const [open, setOpen] = useState(false);
  const branch = branches.find((option) => option.value === line.branchId)?.label;

  const pricing = [
    `${String(line.quantity)} × ${money(line.unitPrice, currency)}`,
    line.discountPercent > 0 && `−${String(line.discountPercent)}%`,
    branch,
  ].filter(Boolean);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        disabled={disabled}
        render={<Button variant="ghost" className="h-auto w-full justify-between text-left" />}
      >
        <span className="flex min-w-0 flex-col">
          <span className="truncate">{line.name}</span>
          <span className="truncate text-xs text-muted-foreground tabular-nums">
            {pricing.join(' · ')}
          </span>
        </span>
        <span className="shrink-0 tabular-nums">{money(line.amount, currency)}</span>
      </Popover.Trigger>
      <Popover.Content variant="flush" align="end" className="w-80" aria-label={title}>
        <LineEditor
          line={line}
          currency={currency}
          onSave={(change) => {
            onSave(change);
            setOpen(false);
          }}
          onRemove={() => {
            onRemove();
            setOpen(false);
          }}
        />
      </Popover.Content>
    </Popover>
  );
};

/** The deal's products as a list of lines with the total under them; a line opens its editor. */
export const DealLines = ({ deal, disabled }: { deal: DealDetail; disabled: boolean }) => {
  const money = useMoney();
  const { t } = useTranslation('sales');
  const handlers = useMutationHandlers([orpc.deals.key(), orpc.stages.key()]);
  const add = useMutation(orpc.dealLines.add.mutationOptions(handlers));
  const update = useMutation(orpc.dealLines.update.mutationOptions(handlers));
  const remove = useMutation(orpc.dealLines.remove.mutationOptions(handlers));
  const { currency } = deal;

  return (
    <PanelSection title={t('products', 'Products')}>
      {deal.lines.length > 0 ? (
        <div className="flex flex-col divide-y">
          {deal.lines.map((line) => (
            <LineRow
              key={line.id}
              line={line}
              currency={currency}
              disabled={disabled}
              onSave={(change) => update.mutate({ id: line.id, line: lineInput(line, change) })}
              onRemove={() => remove.mutate({ id: line.id })}
            />
          ))}
        </div>
      ) : (
        <span className="text-xs text-muted-foreground">
          {t('no-deal-products', 'No products on this deal yet.')}
        </span>
      )}
      <ProductPicker
        currency={currency}
        disabled={disabled}
        onPick={(productId) => add.mutate({ dealId: deal.id, lines: [{ productId, quantity: 1 }] })}
      />
      {deal.lines.length > 0 && (
        <dl className="flex flex-col gap-1 border-t pt-2 text-sm">
          {deal.unusedAmount > 0 && (
            <div className="flex justify-between text-muted-foreground">
              <dt>{t('unused', 'Unused')}</dt>
              <dd className="tabular-nums">{money(deal.unusedAmount, currency)}</dd>
            </div>
          )}
          <div className="flex justify-between font-medium">
            <dt>{t('total', 'Total')}</dt>
            <dd className="tabular-nums">{money(deal.totalAmount, currency)}</dd>
          </div>
        </dl>
      )}
    </PanelSection>
  );
};
