import type { Product } from '@erxes/core-contract';
import {
  IconCalendarEvent,
  IconCategory,
  IconCircleCheck,
  IconCoins,
  IconCurrency,
  IconDiscount,
  IconFileCheck,
  IconGiftCard,
  IconHash,
  IconReceipt2,
  IconRosetteDiscount,
  IconRuler,
  IconTicket,
  IconUser,
} from '@tabler/icons-react';
import { RecordTable, type RecordTableColumnDef } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { column } from '~/components/CursorTable.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { DealLine } from '~/lib/types.ts';
import { DiscountCell, LineNameCell, PriceCell, QuantityCell, UsedCell } from './lineCells.tsx';
import { DiscountAmountCell, DiscountPercentCell } from './lineDiscountCells.tsx';
import type { LineChange } from './lineDraft.ts';
import {
  AssigneeCell,
  CurrencyCell,
  KindCell,
  LineDateCell,
  MoneyCell,
  TaxPercentCell,
  TeamCell,
  TotalDiscountCell,
  UnitCell,
  VatCell,
} from './lineExtraCells.tsx';
import { type LineActions, LineMenu } from './LineMenu.tsx';

/** What the columns need from the tab. */
interface Columns {
  /** "All columns": the kind and unit, every discount, tax, currency, VAT, who, where and when. */
  all: boolean;
  disabled: boolean;
  canChangePrices: boolean;
  products: Map<string, Product>;
  /** Products on more than one line. */
  repeated: Set<string>;
  actions: LineActions;
  change: (line: DealLine, change: LineChange) => void;
  changeCurrency: (line: DealLine, currency: string) => void;
}

/**
 * Before the amount, "All columns" shows each discount apart: the member's own as a percent and
 * an amount, what pricing plans, the coupon and the vouchers took off, and all of them together.
 */
const useDiscountColumns = ({ disabled, change }: Columns) => {
  const { t } = useTranslation('sales');

  const cell = (line: DealLine) => ({
    line,
    disabled: disabled || line.bonus,
    onChange: (next: LineChange) => change(line, next),
  });

  return [
    column<DealLine>(
      'discountPercent',
      t('discount-percent', 'Discount %'),
      FIELD_ICONS.percent,
      100,
      (line) => <DiscountPercentCell {...cell(line)} />,
    ),
    column<DealLine>('manualDiscount', t('discount', 'Discount'), IconDiscount, 110, (line) => (
      <DiscountAmountCell {...cell(line)} />
    )),
    column<DealLine>(
      'pricingDiscount',
      t('plan-discount', 'Pricing plan'),
      IconRosetteDiscount,
      130,
      (line) => <MoneyCell value={line.pricingDiscount} currency={line.currency} />,
    ),
    column<DealLine>('couponDiscount', t('coupon-discount', 'Coupon'), IconTicket, 110, (line) => (
      <MoneyCell value={line.couponDiscount} currency={line.currency} />
    )),
    column<DealLine>(
      'voucherDiscount',
      t('voucher-discount', 'Vouchers'),
      IconGiftCard,
      110,
      (line) => <MoneyCell value={line.voucherDiscount} currency={line.currency} />,
    ),
    column<DealLine>(
      'discount',
      t('total-discount', 'Total discount'),
      FIELD_ICONS.percent,
      150,
      (line) => <TotalDiscountCell line={line} />,
    ),
  ];
};

/** The columns "All columns" adds after the amount. */
const useDetailColumns = ({ disabled, change, changeCurrency }: Columns) => {
  const { t } = useTranslation('sales');

  const cell = (line: DealLine) => ({
    line,
    disabled: disabled || line.bonus,
    onChange: (next: LineChange) => change(line, next),
  });

  return [
    column<DealLine>('taxPercent', t('tax-percent', 'Tax %'), FIELD_ICONS.tax, 80, (line) => (
      <TaxPercentCell {...cell(line)} />
    )),
    column<DealLine>('tax', t('tax', 'Tax'), IconReceipt2, 110, (line) => (
      <MoneyCell value={line.tax} currency={line.currency} />
    )),
    column<DealLine>('currency', t('currency', 'Currency'), IconCurrency, 100, (line) => (
      <CurrencyCell {...cell(line)} onCurrency={(currency) => changeCurrency(line, currency)} />
    )),
    column<DealLine>('vatApplied', t('vat-applied', 'VAT out'), IconFileCheck, 90, (line) => (
      <VatCell {...cell(line)} />
    )),
    column<DealLine>('assignedUserId', t('assignee', 'Assignee'), IconUser, 160, (line) => (
      <AssigneeCell {...cell(line)} />
    )),
    column<DealLine>('branchId', t('branch', 'Branch'), FIELD_ICONS.branch, 150, (line) => (
      <TeamCell {...cell(line)} kind="branch" />
    )),
    column<DealLine>(
      'departmentId',
      t('department', 'Department'),
      FIELD_ICONS.department,
      150,
      (line) => <TeamCell {...cell(line)} kind="department" />,
    ),
    column<DealLine>('startDate', t('start-date', 'Start date'), FIELD_ICONS.date, 130, (line) => (
      <LineDateCell {...cell(line)} field="startDate" />
    )),
    column<DealLine>('endDate', t('end-date', 'End date'), IconCalendarEvent, 130, (line) => (
      <LineDateCell {...cell(line)} field="endDate" />
    )),
  ];
};

/**
 * The lines table's columns: the row menu (its header picks the columns) and selection, then
 * name, used, quantity, price, the member's discount and the amount. "All columns" adds the kind
 * and unit beside the name and the rest after them, as the old deal sheet's expand view had them.
 * A pricing plan's bonus line is read only.
 */
export const useLineColumns = (columns: Columns): RecordTableColumnDef<DealLine>[] => {
  const { t } = useTranslation('sales');
  const { all, disabled, canChangePrices, products, repeated, actions, change } = columns;
  const discounts = useDiscountColumns(columns);
  const details = useDetailColumns(columns);
  const productOf = (line: DealLine) => (line.productId ? products.get(line.productId) : undefined);

  const cell = (line: DealLine) => ({
    line,
    disabled: disabled || line.bonus,
    onChange: (next: LineChange) => change(line, next),
  });

  return [
    {
      id: 'more',
      header: () => <RecordTable.ColumnSelector />,
      cell: ({ row }) =>
        disabled || row.original.bonus ? null : <LineMenu line={row.original} actions={actions} />,
      size: 33,
    },
    ...(actions.remove && !disabled ? [RecordTable.checkboxColumnOf<DealLine>()] : []),
    ...(all
      ? [
          column<DealLine>('type', t('type', 'Type'), IconCategory, 96, (line) => (
            <KindCell kind={productOf(line)?.kind} />
          )),
        ]
      : []),
    column<DealLine>(
      'name',
      t('products-services', 'Products & services'),
      FIELD_ICONS.product,
      200,
      (line) => (
        <LineNameCell
          line={line}
          product={productOf(line)}
          repeated={Boolean(line.productId && repeated.has(line.productId))}
          showKind={!all}
        />
      ),
    ),
    ...(all
      ? [
          column<DealLine>('unit', t('unit', 'Unit'), IconRuler, 80, (line) => (
            <UnitCell unit={line.unit} />
          )),
        ]
      : []),
    column<DealLine>('used', t('used', 'Used'), IconCircleCheck, 72, (line) => (
      <UsedCell {...cell(line)} />
    )),
    column<DealLine>('quantity', t('quantity', 'Quantity'), IconHash, 104, (line) => (
      <QuantityCell {...cell(line)} />
    )),
    column<DealLine>('unitPrice', t('unit-price', 'Unit price'), IconCoins, 100, (line) => (
      <PriceCell {...cell(line)} canChangePrices={canChangePrices} />
    )),
    ...(all
      ? discounts
      : [
          column<DealLine>(
            'manualDiscount',
            t('manual-discount', 'Manual discount'),
            IconDiscount,
            104,
            (line) => <DiscountCell {...cell(line)} />,
          ),
        ]),
    column<DealLine>('amount', t('amount', 'Amount'), FIELD_ICONS.amount, 112, (line) => (
      <MoneyCell value={line.amount} currency={line.currency} strong />
    )),
    ...(all ? details : []),
  ];
};
