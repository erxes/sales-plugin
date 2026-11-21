import type { Product } from '@erxes/core-contract';
import { memberQueries } from '@erxes/core-contract/client';
import {
  Badge,
  Checkbox,
  MemberInline,
  NumberField,
  RecordTableInlineCell,
  SelectMember,
  useFormat,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { CurrencySelect } from '~/components/CurrencySelect.tsx';
import { DateField } from '~/components/pickers.tsx';
import { TeamSelect } from '~/components/teamPickers.tsx';
import type { TeamKind } from '~/lib/types.ts';
import { type CellProps, useAmount } from './lineCells.tsx';
import { grossOf } from './lineDraft.ts';

// The cells "All columns" adds: the kind and unit, every discount, tax, currency, VAT and who
// and where.

/** Goods or service, in words; a line typed in by hand has no product to say. */
export const KindCell = ({ kind }: { kind: Product['kind'] | undefined }) => {
  const { t } = useTranslation('sales');

  return (
    <RecordTableInlineCell>
      {kind ? (
        <Badge variant={kind === 'service' ? 'info' : 'secondary'} size="sm">
          {kind === 'service' ? t('service', 'Service') : t('goods', 'Goods')}
        </Badge>
      ) : (
        '—'
      )}
    </RecordTableInlineCell>
  );
};

/** The unit the line is counted in: its product's, as core keeps one unit a product. */
export const UnitCell = ({ unit }: { unit: string | null }) => (
  <RecordTableInlineCell>
    <span className="truncate">{unit || '—'}</span>
  </RecordTableInlineCell>
);

/** A read-only amount of the line, in its currency's main unit; `strong` for the line's total. */
export const MoneyCell = ({
  value,
  currency,
  strong,
}: {
  value: number;
  currency: string;
  strong?: boolean;
}) => {
  const amount = useAmount();

  return (
    <RecordTableInlineCell className="justify-end">
      <span className={strong ? 'truncate font-semibold tabular-nums' : 'truncate tabular-nums'}>
        {value === 0 && !strong ? '—' : amount(value, currency)}
      </span>
    </RecordTableInlineCell>
  );
};

/** Every discount on the line together, as a share of it and an amount: "5% · 63,700". */
export const TotalDiscountCell = ({ line }: Pick<CellProps, 'line'>) => {
  const amount = useAmount();
  const gross = grossOf(line);
  const percent = gross > 0 ? Math.round((line.discount * 1000) / gross) / 10 : 0;

  return (
    <RecordTableInlineCell className="justify-end">
      <span className="truncate tabular-nums text-muted-foreground">
        {line.discount > 0 ? `${String(percent)}% · ${amount(line.discount, line.currency)}` : '—'}
      </span>
    </RecordTableInlineCell>
  );
};

export const TaxPercentCell = ({ line, disabled, onChange }: CellProps) => {
  const { t } = useTranslation('sales');

  if (disabled) {
    return (
      <RecordTableInlineCell className="justify-end">
        {String(line.taxPercent)}
      </RecordTableInlineCell>
    );
  }

  return (
    <NumberField
      scope={`sales-deal-line.${line.id}.tax`}
      value={line.taxPercent}
      formatValue={String}
      aria-label={t('tax-percent-value-of', '{{value}}, tax % of {{name}}', {
        value: String(line.taxPercent),
        name: line.name,
      })}
      className="justify-end"
      onSave={(taxPercent) => {
        if (taxPercent >= 0 && taxPercent <= 100) onChange({ taxPercent });
      }}
    />
  );
};

export const CurrencyCell = ({
  line,
  disabled,
  onCurrency,
}: Omit<CellProps, 'onChange'> & { onCurrency: (currency: string) => void }) => {
  const { t } = useTranslation('sales');

  return (
    <RecordTableInlineCell>
      <CurrencySelect
        className="w-full"
        label={t('currency-of', 'Currency of {{name}}', { name: line.name })}
        disabled={disabled}
        value={line.currency}
        onChange={onCurrency}
      />
    </RecordTableInlineCell>
  );
};

/** The VAT is out of the unit price already; "Apply VAT" leaves such lines alone. */
export const VatCell = ({ line, disabled, onChange }: CellProps) => {
  const { t } = useTranslation('sales');

  return (
    <RecordTableInlineCell className="justify-center">
      <Checkbox
        checked={line.vatApplied}
        disabled={disabled}
        aria-label={t('vat-applied-of', 'VAT is out of the price of {{name}}', {
          name: line.name,
        })}
        onCheckedChange={(vatApplied) => onChange({ vatApplied })}
      />
    </RecordTableInlineCell>
  );
};

/** Who sells or does the line; they join the deal's assignees. */
export const AssigneeCell = ({ line, disabled, onChange }: CellProps) => {
  const { t } = useTranslation('sales');

  if (disabled) {
    return (
      <RecordTableInlineCell>
        <MemberInline memberId={line.assignedUserId} members={memberQueries} />
      </RecordTableInlineCell>
    );
  }

  return (
    <SelectMember.InlineCell
      scope={`sales-deal-line.${line.id}.assignee`}
      value={line.assignedUserId}
      members={memberQueries}
      noneLabel={t('nobody', 'Nobody')}
      aria-label={t('line-assignee', 'Who does {{name}}', { name: line.name })}
      onValueChange={(assignedUserId) => onChange({ assignedUserId })}
    />
  );
};

export const TeamCell = ({ line, kind, disabled, onChange }: CellProps & { kind: TeamKind }) => {
  const { t } = useTranslation('sales');

  return (
    <RecordTableInlineCell>
      <TeamSelect
        kind={kind}
        variant="ghost"
        className="w-full"
        disabled={disabled}
        label={
          kind === 'branch'
            ? t('line-branch', 'Branch of {{name}}', { name: line.name })
            : t('line-department', 'Department of {{name}}', { name: line.name })
        }
        value={kind === 'branch' ? line.branchId : line.departmentId}
        onChange={(id) => onChange(kind === 'branch' ? { branchId: id } : { departmentId: id })}
      />
    </RecordTableInlineCell>
  );
};

/** When the line starts or ends, such as a service's dates. */
export const LineDateCell = ({
  line,
  field,
  disabled,
  onChange,
}: CellProps & { field: 'startDate' | 'endDate' }) => {
  const { t } = useTranslation('sales');
  const format = useFormat();
  const value = line[field];

  if (disabled) {
    return <RecordTableInlineCell>{value ? format.date(value) : ''}</RecordTableInlineCell>;
  }

  return (
    <RecordTableInlineCell>
      <DateField
        variant="ghost"
        className="w-full"
        value={value}
        label={
          field === 'startDate'
            ? t('line-start-of', 'Start of {{name}}', { name: line.name })
            : t('line-end-of', 'End of {{name}}', { name: line.name })
        }
        placeholder="—"
        onChange={(date) =>
          onChange(field === 'startDate' ? { startDate: date } : { endDate: date })
        }
      />
    </RecordTableInlineCell>
  );
};
