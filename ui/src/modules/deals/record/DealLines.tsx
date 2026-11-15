import { IconTrash } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, Input, Label, PanelSection, Popover } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ProductPicker } from '~/components/ProductPicker.tsx';
import { TeamSelect, useTeamOptions } from '~/components/teamPickers.tsx';
import { toMajor, toMinor, useMoney } from '~/lib/format.ts';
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

/** A number typed in the editor, or null while it is not one the line can take. */
const parse = (text: string, max = Number.POSITIVE_INFINITY) => {
  const value = Number(text);

  return text.trim() !== '' && Number.isFinite(value) && value >= 0 && value <= max ? value : null;
};

/** Quantity, price, discount and branch of one line, saved together with Done. */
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
  const [quantity, setQuantity] = useState(String(line.quantity));
  const [price, setPrice] = useState(String(toMajor(line.unitPrice, currency)));
  const [discount, setDiscount] = useState(String(line.discountPercent));
  const [branchId, setBranchId] = useState(line.branchId);
  const parsed = { quantity: parse(quantity), price: parse(price), discount: parse(discount, 100) };

  const valid =
    parsed.quantity !== null &&
    parsed.quantity > 0 &&
    parsed.price !== null &&
    parsed.discount !== null;

  const submit = () => {
    if (!valid) return;

    onSave({
      quantity: parsed.quantity ?? line.quantity,
      unitPrice: toMinor(parsed.price ?? 0, currency),
      discountPercent: parsed.discount ?? 0,
      branchId,
    });
  };

  const field = (id: string, label: string, value: string, set: (text: string) => void) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`${line.id}-${id}`}>{label}</Label>
      <Input
        id={`${line.id}-${id}`}
        inputMode="decimal"
        value={value}
        onChange={(event) => set(event.target.value)}
      />
    </div>
  );

  return (
    <form
      className="flex flex-col gap-3 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <span className="truncate text-sm font-medium">{line.name}</span>
      <div className="grid grid-cols-2 gap-3">
        {field('quantity', t('quantity', 'Quantity'), quantity, setQuantity)}
        {field('price', t('unit-price', 'Unit price'), price, setPrice)}
        {field('discount', t('discount-percent', 'Discount %'), discount, setDiscount)}
        <div className="flex flex-col gap-1.5">
          <Label>{t('branch', 'Branch')}</Label>
          <TeamSelect
            kind="branch"
            variant="outline"
            label={t('line-branch', 'Branch of {{name}}', { name: line.name })}
            empty={t('none', 'None')}
            value={branchId}
            onChange={setBranchId}
          />
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Button type="button" variant="ghost" onClick={onRemove}>
          <IconTrash />
          {t('remove', 'Remove')}
        </Button>
        <span className="flex-1" />
        <Button type="submit" disabled={!valid}>
          {t('done', 'Done')}
        </Button>
      </div>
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
      <Popover.Content variant="flush" align="end" className="w-80">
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
          {t('no-products', 'No products on this deal yet.')}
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
