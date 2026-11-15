import { IconTrash } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, Input, PanelSection, Table } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ProductPicker } from '~/components/ProductPicker.tsx';
import { TeamSelect } from '~/components/teamPickers.tsx';
import { toMajor, toMinor, useMoney } from '~/lib/format.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { DealDetail, DealLine } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

type LineChange = {
  quantity?: number;
  unitPrice?: number;
  discountPercent?: number;
  branchId?: string | null;
};

/** The line as the API takes it back, with `change` applied. */
const lineInput = (line: DealLine, change: LineChange) => ({
  productId: line.productId,
  name: line.name,
  unit: line.unit,
  quantity: change.quantity ?? line.quantity,
  unitPrice: change.unitPrice ?? line.unitPrice,
  // A fixed discount the line was given stays fixed; otherwise the percent decides.
  ...(line.discountPercent === 0 && line.discount > 0 && change.discountPercent === undefined
    ? { discount: line.discount }
    : {}),
  discountPercent: change.discountPercent ?? line.discountPercent,
  taxPercent: line.taxPercent,
  vatApplied: line.vatApplied,
  used: line.used,
  assignedUserId: line.assignedUserId,
  branchId: change.branchId === undefined ? line.branchId : change.branchId,
  departmentId: line.departmentId,
});

/** A number cell that saves when it loses focus with a new value. */
const NumberCell = ({
  value,
  label,
  onSave,
  disabled,
}: {
  value: number;
  label: string;
  onSave: (value: number) => void;
  disabled: boolean;
}) => (
  <Input
    key={value}
    type="number"
    min={0}
    step="any"
    aria-label={label}
    disabled={disabled}
    defaultValue={value}
    className="h-8 w-24 text-right"
    onBlur={(event) => {
      const next = Number(event.target.value);

      if (Number.isFinite(next) && next >= 0 && next !== value) onSave(next);
    }}
  />
);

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
  const { t } = useTranslation('sales');

  return (
    <Table.Row>
      <Table.Cell className="max-w-48">
        <span className="block truncate">{line.name}</span>
      </Table.Cell>
      <Table.Cell className="text-right">
        <NumberCell
          value={line.quantity}
          label={t('quantity', 'Qty')}
          disabled={disabled}
          onSave={(quantity) => quantity > 0 && onSave({ quantity })}
        />
      </Table.Cell>
      <Table.Cell className="text-right">
        <NumberCell
          value={toMajor(line.unitPrice, currency)}
          label={t('unit-price', 'Price')}
          disabled={disabled}
          onSave={(price) => onSave({ unitPrice: toMinor(price, currency) })}
        />
      </Table.Cell>
      <Table.Cell className="text-right">
        <NumberCell
          value={line.discountPercent}
          label={t('discount-percent', 'Discount %')}
          disabled={disabled}
          onSave={(discountPercent) => discountPercent <= 100 && onSave({ discountPercent })}
        />
      </Table.Cell>
      <Table.Cell>
        <TeamSelect
          kind="branch"
          variant="ghost"
          className="w-32"
          label={t('line-branch', 'Branch of {{name}}', { name: line.name })}
          empty={t('none', 'None')}
          disabled={disabled}
          value={line.branchId}
          onChange={(branchId) => onSave({ branchId })}
        />
      </Table.Cell>
      <Table.Cell className="text-right">
        <span className="tabular-nums">{money(line.amount, currency)}</span>
      </Table.Cell>
      <Table.Cell>
        <Button
          variant="ghost"
          size="icon"
          disabled={disabled}
          aria-label={t('remove-line', 'Remove {{name}}', { name: line.name })}
          onClick={onRemove}
        >
          <IconTrash className="size-4" />
        </Button>
      </Table.Cell>
    </Table.Row>
  );
};

/** The deal's products: add from core's catalog, change quantity, price and discount. */
export const DealLines = ({ deal, disabled }: { deal: DealDetail; disabled: boolean }) => {
  const money = useMoney();
  const { t } = useTranslation('sales');
  const handlers = useMutationHandlers([orpc.deals.key(), orpc.stages.key()]);
  const add = useMutation(orpc.dealLines.add.mutationOptions(handlers));
  const update = useMutation(orpc.dealLines.update.mutationOptions(handlers));
  const remove = useMutation(orpc.dealLines.remove.mutationOptions(handlers));
  const { currency } = deal;

  const save = (line: DealLine, change: LineChange) =>
    update.mutate({ id: line.id, line: lineInput(line, change) });

  return (
    <PanelSection title={t('products', 'Products')}>
      {deal.lines.length > 0 && (
        // A narrow panel scrolls the lines sideways instead of squeezing their inputs together.
        <div className="overflow-x-auto">
          <Table className="min-w-160">
            <Table.Header>
              <Table.Row>
                <Table.Head>{t('product', 'Product')}</Table.Head>
                <Table.Head className="text-right">{t('quantity', 'Qty')}</Table.Head>
                <Table.Head className="text-right">{t('unit-price', 'Price')}</Table.Head>
                <Table.Head className="text-right">
                  {t('discount-percent', 'Discount %')}
                </Table.Head>
                <Table.Head>{t('branch', 'Branch')}</Table.Head>
                <Table.Head className="text-right">{t('amount', 'Amount')}</Table.Head>
                <Table.Head />
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {deal.lines.map((line) => (
                <LineRow
                  key={line.id}
                  line={line}
                  currency={currency}
                  disabled={disabled}
                  onSave={(change) => save(line, change)}
                  onRemove={() => remove.mutate({ id: line.id })}
                />
              ))}
            </Table.Body>
          </Table>
        </div>
      )}
      <span className="flex items-center gap-4 text-xs">
        <ProductPicker
          currency={currency}
          disabled={disabled}
          onPick={(productId) =>
            add.mutate({ dealId: deal.id, lines: [{ productId, quantity: 1 }] })
          }
        />
        <span className="flex-1" />
        {deal.unusedAmount > 0 && (
          <span className="text-muted-foreground">
            {t('unused', 'Unused')} {money(deal.unusedAmount, currency)}
          </span>
        )}
        <span className="font-medium tabular-nums">
          {t('total', 'Total')} {money(deal.totalAmount, currency)}
        </span>
      </span>
    </PanelSection>
  );
};
