import { ArrowRightIcon, FileDiffIcon, HistoryIcon, PackageIcon } from 'lucide-react';
import { useConfig } from '@/hooks/useConfig';
import { ITEM_STATUS_LABELS } from '@/lib/constants';
import { formatMoney } from '@/lib/money';
import { PanelField } from '@/modules/record-side-panel/PanelField';
import { PanelSection } from '@/modules/record-side-panel/PanelSection';
import {
  discountIsAmount,
  fieldChanges,
  fieldLabel,
  formatValue,
  isEmptyValue,
  type itemChanges,
  objectEntries,
  type OrderLog,
} from './orderLogUtils';

type Items = NonNullable<ReturnType<typeof itemChanges>>;

type Change = OrderLog['changes'][number];

/** A field's value as the till names it, or an object's filled fields one under another. */
const ValueView = ({
  field,
  value,
  isAmount,
}: {
  field: string;
  value: unknown;
  isAmount: boolean;
}) => {
  const { currency } = useConfig();
  const entries = objectEntries(value);

  if (!entries?.length) {
    return <span className="break-all">{formatValue(field, value, currency, isAmount)}</span>;
  }

  return (
    <span className="flex flex-col gap-0.5">
      {entries.map(([key, entry]) => (
        <span key={key} className="flex min-w-0 gap-2">
          <span className="flex-none text-muted-foreground">{fieldLabel(key)}</span>
          <span className="min-w-0 break-all">{formatValue(key, entry, currency)}</span>
        </span>
      ))}
    </span>
  );
};

/** The value before, struck through, then the value after; only the after when it is new. */
const ChangeValue = ({ log, change }: { log: OrderLog; change: Change }) => {
  const after = (
    <ValueView
      field={change.field}
      value={change.newValue}
      isAmount={discountIsAmount(log, 'newValue')}
    />
  );

  if (isEmptyValue(change.oldValue)) {
    return <span className="block min-w-0 py-1.5 font-medium">{after}</span>;
  }

  return (
    <span className="flex min-w-0 items-start gap-1.5 py-1.5">
      <span className="min-w-0 text-muted-foreground line-through decoration-muted-foreground/40">
        <ValueView
          field={change.field}
          value={change.oldValue}
          isAmount={discountIsAmount(log, 'oldValue')}
        />
      </span>
      <ArrowRightIcon className="mt-0.5 size-3 flex-none text-zinc-400" aria-label="болсон" />
      <span className="min-w-0 font-medium">{after}</span>
    </span>
  );
};

/** The order's or cash-up's fields that changed. */
export const FieldChanges = ({ log }: { log: OrderLog }) => {
  const changes = fieldChanges(log);

  return (
    <PanelSection title={`Өөрчлөлт (${changes.length})`} nested>
      {!changes.length && (
        <p className="px-1 text-xs text-muted-foreground">Өөрчлөгдсөн талбар байхгүй</p>
      )}
      {changes.map((change) => (
        <PanelField key={change.field} icon={FileDiffIcon} label={fieldLabel(change.field)} bare>
          <div className="px-2 text-xs">
            <ChangeValue log={log} change={change} />
          </div>
        </PanelField>
      ))}
    </PanelSection>
  );
};

/** The cart's lines at one side of the change. */
const ItemsSnapshot = ({ title, items }: { title: string; items: Items['before'] }) => {
  const { currency } = useConfig();

  return (
    <PanelSection title={`${title} (${items.length})`} nested>
      {!items.length && <p className="px-1 text-xs text-muted-foreground">Бараагүй</p>}
      {items.map((item) => (
        <PanelField key={item.id} icon={PackageIcon} label={item.name || item.productId}>
          <span className="flex w-full flex-col gap-0.5">
            <span className="flex items-baseline justify-between gap-2 tabular-nums">
              <span>
                {item.quantity} × {formatMoney(item.unitPrice, currency)}
              </span>
              {item.discount ? (
                <span className="text-muted-foreground">
                  −{formatMoney(item.discount, currency)}
                </span>
              ) : null}
            </span>
            {(item.status || item.description) && (
              <span className="wrap-break-word text-muted-foreground">
                {[item.status && ITEM_STATUS_LABELS[item.status], item.description]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            )}
          </span>
        </PanelField>
      ))}
    </PanelSection>
  );
};

/** What the cashier took off, then the lines before and after. */
export const ItemChanges = ({ items }: { items: Items }) => (
  <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-2">
    {Boolean(items.actions.length) && (
      <PanelSection title="Үйлдэл" nested>
        {items.actions.map((action) => (
          <PanelField
            key={action.itemId}
            icon={HistoryIcon}
            label={action.productName || action.productId}
          >
            <span className="tabular-nums">
              {action.action === 'removed' ? 'Устгасан' : 'Тоо бууруулсан'}: {action.beforeCount} →{' '}
              {action.afterCount}
            </span>
          </PanelField>
        ))}
      </PanelSection>
    )}
    <ItemsSnapshot title="Өмнө" items={items.before} />
    <ItemsSnapshot title="Дараа" items={items.after} />
  </div>
);
