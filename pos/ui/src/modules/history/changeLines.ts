import { ITEM_STATUS_LABELS } from '@/lib/constants';
import { formatMoney } from '@/lib/money';
import {
  discountIsAmount,
  fieldChanges,
  fieldLabel,
  formatValue,
  itemChanges,
  objectEntries,
  type OrderLog,
} from '@/modules/logs/orderLogUtils';

/** One change of a log, as a line: what changed, from what, to what. */
export type ChangeLine = {
  key: string;
  label: string;
  before?: string;
  after: string;
  tone?: 'added' | 'removed';
};

type LogLine = NonNullable<ReturnType<typeof itemChanges>>['after'][number];

/** How one line differs between before and after: its count, price and kitchen status. */
const lineDiffs = (before: LogLine, after: LogLine, money: (amount: number) => string) => {
  const name = after.name || after.productId;
  const status = (line: LogLine) => (line.status ? ITEM_STATUS_LABELS[line.status] : '—');
  const lines: ChangeLine[] = [];

  if (before.quantity !== after.quantity)
    lines.push({
      key: `count-${after.id}`,
      label: name,
      before: `${before.quantity} ширхэг`,
      after: `${after.quantity} ширхэг`,
    });

  if (before.unitPrice !== after.unitPrice)
    lines.push({
      key: `price-${after.id}`,
      label: `${name} · үнэ`,
      before: money(before.unitPrice),
      after: money(after.unitPrice),
    });

  if (before.status !== after.status)
    lines.push({
      key: `status-${after.id}`,
      label: `${name} · төлөв`,
      before: status(before),
      after: status(after),
    });

  return lines;
};

/** The lines added, changed and taken off. */
const itemLines = (log: OrderLog, money: (amount: number) => string): ChangeLine[] => {
  const items = itemChanges(log);

  if (!items) return [];

  const changed = items.after.flatMap((line): ChangeLine[] => {
    const before = items.before.find((old) => old.id === line.id);

    if (before) return lineDiffs(before, line, money);

    return [
      {
        key: `add-${line.id}`,
        label: line.name || line.productId,
        after: `${line.quantity} ширхэг нэмсэн`,
        tone: 'added',
      },
    ];
  });

  const removed = items.before
    .filter((old) => !items.after.some((line) => line.id === old.id))
    .map((old): ChangeLine => ({
      key: `remove-${old.id}`,
      label: old.name || old.productId,
      after: `${old.quantity} ширхэг хассан`,
      tone: 'removed',
    }));

  return [...changed, ...removed];
};

/** A field's change; an object's (the return's) is a line per field of it that changed. */
const fieldLines = (
  log: OrderLog,
  change: OrderLog['changes'][number],
  currency: string,
): ChangeLine[] => {
  const label = fieldLabel(change.field);
  const before = objectEntries(change.oldValue);
  const after = objectEntries(change.newValue);

  if (!before && !after)
    return [
      {
        key: change.field,
        label,
        before: formatValue(
          change.field,
          change.oldValue,
          currency,
          discountIsAmount(log, 'oldValue'),
        ),
        after: formatValue(
          change.field,
          change.newValue,
          currency,
          discountIsAmount(log, 'newValue'),
        ),
      },
    ];

  const was = new Map(before ?? []);
  const is = new Map(after ?? []);

  return [...new Set([...was.keys(), ...is.keys()])].map((key) => ({
    key: `${change.field}-${key}`,
    label: `${label} · ${fieldLabel(key)}`,
    before: formatValue(key, was.get(key), currency),
    after: formatValue(key, is.get(key), currency),
  }));
};

/** What a log changed, a line each; a value that was empty before shows only after. */
export const changeLines = (log: OrderLog, currency: string): ChangeLine[] =>
  [
    ...fieldChanges(log).flatMap((change) => fieldLines(log, change, currency)),
    ...itemLines(log, (amount) => formatMoney(amount, currency)),
  ]
    .filter((line) => line.before !== line.after)
    .map((line) => (line.before === '—' ? { ...line, before: undefined } : line));
