import { Spinner, cn } from 'erxes-ui';
import { useSlotActions } from './SlotActions';
import { SlotItem } from './SlotItem';
import { SLOT_STATUSES, type SlotStatus } from './slotStatuses';
import { useTables } from './useTables';

export const Slots = () => {
  const { slots, loading } = useTables();
  const actions = useSlotActions();
  const tables = slots.filter(({ option }) => !option.decor);

  if (!loading && !tables.length) return null;

  const countOf = (status: SlotStatus) => tables.filter((table) => table.status === status).length;

  return (
    <aside
      aria-label="Ширээ"
      className="flex shrink-0 items-center gap-2 overflow-hidden border-b bg-background px-2 py-1.5 text-foreground xl:w-56 xl:flex-col xl:items-stretch xl:gap-0 xl:border-b-0 xl:border-r xl:p-0"
    >
      <div className="flex shrink-0 items-center gap-2 xl:h-10 xl:border-b xl:px-3">
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium">Ширээ</h2>
        {!loading && (
          <div className="hidden items-center gap-2 xl:flex">
            {SLOT_STATUSES.map(({ value, label, dotClassName }) => (
              <span
                key={value}
                title={label}
                className="flex items-center gap-1 text-xs font-medium tabular-nums text-muted-foreground"
              >
                <span className={cn('size-1.5 rounded-full', dotClassName)} aria-hidden />
                <span className="sr-only">{label}</span>
                {countOf(value)}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="flex min-w-0 gap-1 overflow-auto xl:min-h-0 xl:flex-1 xl:flex-col xl:p-2">
        {loading ? (
          <Spinner />
        ) : (
          tables.map(({ table, orders, status }) => (
            <SlotItem
              key={table.code}
              table={table}
              orders={orders}
              status={status}
              actions={actions}
            />
          ))
        )}
      </div>
      {actions.dialog}
    </aside>
  );
};
