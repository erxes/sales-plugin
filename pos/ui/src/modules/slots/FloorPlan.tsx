import { Spinner, DropdownMenu, cn } from 'erxes-ui';
import { cva } from 'class-variance-authority';
import { useAtomValue } from 'jotai';
import { type ComponentProps, useId } from 'react';
import type { OrderRow, Slot } from '@/lib/types';
import { selectedTabAtom } from '@/store/ui.store';
import { SlotActions, type SlotActionsApi, useSlotActions } from './SlotActions';
import type { SlotStatus } from './slotStatuses';
import { type SlotOption, useTables } from './useTables';

const PLACED =
  'absolute top-(--slot-top) left-(--slot-left) z-(--slot-z) h-(--slot-height) w-(--slot-width) rotate-(--slot-rotate) rounded-(--slot-radius)';

const slotVariants = cva(
  `${PLACED} flex cursor-pointer items-center justify-center border text-sm font-semibold transition-colors`,
  {
    variants: {
      status: {
        serving: 'border-primary bg-primary text-primary-foreground shadow-sm hover:bg-primary/90',
        available: 'border-primary/25 bg-primary/10 text-primary-text hover:bg-primary/15',
        reserved:
          'border-dashed border-primary/60 bg-background text-primary-text hover:bg-primary/5',
      },
      active: { true: 'ring-2 ring-primary ring-offset-2', false: '' },
    },
    defaultVariants: { status: 'available', active: false },
  },
);

const PLACE = { size: 80, gap: 16, perRow: 8 };

const placeOf = (option: SlotOption, index: number) => {
  const step = PLACE.size + PLACE.gap;

  const place: Record<`--${string}`, string> = {
    '--slot-width': `${option.width ?? PLACE.size}px`,
    '--slot-height': `${option.height ?? PLACE.size}px`,
    '--slot-top': `${option.top ?? PLACE.gap + Math.floor(index / PLACE.perRow) * step}px`,
    '--slot-left': `${option.left ?? PLACE.gap + (index % PLACE.perRow) * step}px`,
    '--slot-rotate': `${option.rotateAngle ?? 0}deg`,
    '--slot-z': `${option.zIndex ?? 0}`,
    '--slot-radius': `${option.borderRadius ?? 0}px`,
  };

  return place;
};

const SlotButton = ({ name, ...props }: ComponentProps<'button'> & { name: string }) => (
  <button type="button" {...props}>
    {name}
  </button>
);

const FloorSlot = ({
  table,
  option,
  orders,
  status,
  index,
  actions,
}: {
  table: Slot;
  option: SlotOption;
  orders: OrderRow[];
  status: SlotStatus;
  index: number;
  actions: SlotActionsApi;
}) => {
  const active = actions.slotCode === table.code;
  const place = placeOf(option, index);
  const className = slotVariants({ status, active });

  if (option.decor) return <div className={cn(PLACED, 'bg-muted')} style={place} />;

  const name = table.name || table.code;

  if (!actions.activeId && !orders.length)
    return (
      <SlotButton
        name={name}
        aria-pressed={active}
        className={className}
        style={place}
        onClick={() => actions.seat(table.code)}
      />
    );

  return (
    <SlotActions table={table} orders={orders} status={status} actions={actions}>
      <DropdownMenu.Trigger
        render={<SlotButton name={name} className={className} style={place} />}
      />
    </SlotActions>
  );
};

const Dots = () => {
  const id = useId();

  return (
    <svg aria-hidden className="pointer-events-none absolute inset-0 size-full text-border">
      <defs>
        <pattern id={id} width="10" height="10" x="-5" y="-5" patternUnits="userSpaceOnUse">
          <circle cx="5" cy="5" r="1" fill="currentColor" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
};

export const FloorPlan = () => {
  const { slots, loading } = useTables();
  const actions = useSlotActions();
  const tab = useAtomValue(selectedTabAtom);

  if (tab === 'products') return null;

  return (
    <div className="relative mb-16 w-full flex-auto overflow-auto rounded-2xl border bg-background p-2 shadow-xs">
      <div className="relative h-full min-h-250 w-full min-w-250">
        <Dots />
        {slots.map(({ table, option, orders, status }, index) => (
          <FloorSlot
            key={table.id}
            table={table}
            option={option}
            orders={orders}
            status={status}
            index={index}
            actions={actions}
          />
        ))}
      </div>
      {loading && <Spinner containerClassName="absolute inset-0" />}
      {actions.dialog}
    </div>
  );
};
