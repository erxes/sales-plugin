import type { Outputs } from '@sales/pos-server';
import { ArrowRight, ChevronRight } from 'lucide-react';

export type OrderLog = Outputs['logs']['list']['logs'][number];

type Change = OrderLog['changes'][number];

interface LogItem {
  id: string;
  productId: string;
  name?: string;
  quantity: number;
  unitPrice: number;
  discount?: number;
  description?: string | null;
  status?: string;
}

interface ItemAction {
  itemId: string;
  productId: string;
  productName?: string;
  action: string;
  beforeCount: number;
  afterCount: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isLogItem = (value: unknown): value is LogItem =>
  isRecord(value) &&
  typeof value['productId'] === 'string' &&
  typeof value['quantity'] === 'number';

const isItemAction = (value: unknown): value is ItemAction =>
  isRecord(value) &&
  typeof value['productId'] === 'string' &&
  typeof value['beforeCount'] === 'number' &&
  typeof value['afterCount'] === 'number';

const listOf = <T,>(value: unknown, is: (one: unknown) => one is T): T[] =>
  Array.isArray(value) ? value.filter(is) : [];

/** A logged value as text: a dash for none, objects as JSON. */
export const valueText = (value: unknown): string => {
  if (value === null || value === undefined || value === '') return '-';

  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  return JSON.stringify(value);
};

/** The cart's lines at one side of a change. */
const ItemSnapshot = ({ value }: { value: unknown }) => {
  const items = listOf(value, isLogItem);

  return (
    <div className="min-w-0 space-y-1">
      {!items.length && <span className="text-muted-foreground">Бараагүй</span>}
      {items.map((item) => (
        <div key={item.id} className="break-words text-xs">
          <span className="font-medium">{item.name || item.productId}</span>
          <span>
            {' '}
            · {item.quantity} × {item.unitPrice}
          </span>
          {!!item.discount && <span> · Хөнгөлөлт: {item.discount}</span>}
          {item.description && <span> · {item.description}</span>}
          {item.status && <span> · {item.status}</span>}
        </div>
      ))}
    </div>
  );
};

const FieldRow = ({ change }: { change: Change }) => (
  <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_16px_minmax(0,1fr)] gap-2 border-t py-1">
    <span className="min-w-0 break-all font-medium">{change.field}</span>
    <span className="min-w-0 whitespace-pre-wrap break-all">{valueText(change.oldValue)}</span>
    <ArrowRight size={12} className="mt-0.5" aria-label="Дараа" />
    <span className="min-w-0 break-all">{valueText(change.newValue)}</span>
  </div>
);

/** The order's or cash-up's fields that changed, folded under a line with the total. */
const FieldChanges = ({ log, changes }: { log: OrderLog; changes: Change[] }) => {
  const total = changes.find((change) => change.field === 'totalAmount');

  return (
    <details className="group/order">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 text-sm [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-1 font-medium">
          <ChevronRight size={14} className="shrink-0 group-open/order:rotate-90" />
          {log.source === 'cover' ? 'Хаалтын мэдээлэл' : 'Захиалгын өөрчлөлт'}
        </span>
        <span className="break-all text-xs">
          {log.source === 'cover'
            ? `Хаалт: ${log.coverId ?? '-'}`
            : `number: ${log.orderNumber ?? '-'}`}
        </span>
        {total !== undefined && (
          <span className="inline-flex flex-wrap items-center gap-2 text-xs">
            totalAmount: {valueText(total.oldValue)}
            <ArrowRight size={12} className="shrink-0" aria-label="Дараа" />
            {valueText(total.newValue)}
          </span>
        )}
      </summary>
      <div className="mt-2 space-y-1 text-xs">
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_16px_minmax(0,1fr)] gap-2 text-muted-foreground">
          <span>Талбар</span>
          <span>Өмнө</span>
          <span />
          <span>Дараа</span>
        </div>
        {changes.map((change) => (
          <FieldRow key={change.field} change={change} />
        ))}
      </div>
    </details>
  );
};

/** The lines before and after, with what the cashier took off. */
const ItemChanges = ({ items, actions }: { items: Change; actions: unknown }) => {
  const before = listOf(items.oldValue, isLogItem).length;
  const after = listOf(items.newValue, isLogItem).length;

  return (
    <details className="group/items">
      <summary className="flex cursor-pointer list-none items-center gap-1 text-sm [&::-webkit-details-marker]:hidden">
        <ChevronRight size={14} className="shrink-0 group-open/items:rotate-90" />
        <span>Барааны өөрчлөлт</span>
        <span className="ml-2 text-xs text-muted-foreground">
          [{before}] / [{after}]
        </span>
      </summary>
      <div className="mt-2 space-y-2">
        {listOf(actions, isItemAction).map((action) => (
          <div key={action.itemId} className="break-words text-xs">
            <strong>{action.productName || action.productId}</strong> ·{' '}
            {action.action === 'removed' ? 'Устгасан' : 'Тоо бууруулсан'}: {action.beforeCount} →{' '}
            {action.afterCount}
          </div>
        ))}
        <div className="grid grid-cols-[minmax(0,1fr)_16px_minmax(0,1fr)] gap-2 sm:gap-3">
          <div className="min-w-0">
            <h3 className="mb-1 text-xs font-semibold">Өмнө ({before})</h3>
            <ItemSnapshot value={items.oldValue} />
          </div>
          <ArrowRight size={14} className="mt-0.5" aria-label="Дараа" />
          <div className="min-w-0">
            <h3 className="mb-1 text-xs font-semibold">Дараа ({after})</h3>
            <ItemSnapshot value={items.newValue} />
          </div>
        </div>
      </div>
    </details>
  );
};

/** What a log changed, as the old change log page showed it. */
export const LogChanges = ({ log }: { log: OrderLog }) => {
  const items = log.changes.find((change) => change.field === 'items');
  const actions = log.changes.find((change) => change.field === 'itemActions')?.newValue;
  const fields = log.changes.filter((change) => !['items', 'itemActions'].includes(change.field));

  return (
    <div className="min-w-0 space-y-2">
      {fields.length > 0 && <FieldChanges log={log} changes={fields} />}
      {items && <ItemChanges items={items} actions={actions} />}
    </div>
  );
};
