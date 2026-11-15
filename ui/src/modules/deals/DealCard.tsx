import { useDraggable, useDroppable } from '@dnd-kit/core';
import { IconCalendar, IconFlag } from '@tabler/icons-react';
import { cn } from 'erxes-ui';
import { memo } from 'react';
import { Contact } from '~/components/Contact.tsx';
import { MemberAvatars } from '~/components/MemberAvatar.tsx';
import { usePriorityLabels } from '~/components/pickers.tsx';
import { useDates, useMoney } from '~/lib/format.ts';
import { useMembers } from '~/lib/people.ts';
import { useNow } from '~/lib/useNow.ts';
import type { Deal, Label } from '~/lib/types.ts';

const PRIORITY_COLORS = {
  critical: 'text-destructive',
  high: 'text-warning',
  normal: 'text-muted-foreground',
  low: 'text-muted-foreground/60',
};

export const CardBody = ({ deal, labels }: { deal: Deal; labels: Label[] }) => {
  const now = useNow();
  const priorities = usePriorityLabels();
  const members = useMembers(deal.assignedUserIds);
  const assignees = deal.assignedUserIds.flatMap((id) => members.get(id) ?? []);
  const money = useMoney();
  const dates = useDates();
  const own = labels.filter((label) => deal.labelIds.includes(label.id));
  const overdue = deal.closeDate && !deal.isComplete && new Date(deal.closeDate).getTime() < now;

  return (
    <>
      {own.length > 0 && (
        <span className="flex flex-wrap gap-1">
          {own.map((label) => (
            <span
              key={label.id}
              className="rounded bg-(--label-color) px-1.5 py-0.5 text-xs font-medium text-white"
              style={{ '--label-color': label.color }}
            >
              {label.name}
            </span>
          ))}
        </span>
      )}
      <span className="text-sm font-medium">
        {deal.number && <span className="mr-1.5 text-muted-foreground">{deal.number}</span>}
        {deal.name}
      </span>
      {deal.totalAmount > 0 && (
        <span className="text-sm tabular-nums">{money(deal.totalAmount, deal.currency)}</span>
      )}
      <span className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
        {deal.priority && (
          <span
            className={cn('flex items-center gap-1', PRIORITY_COLORS[deal.priority])}
            title={priorities[deal.priority]}
          >
            <IconFlag className="size-3.5" />
          </span>
        )}
        {deal.closeDate && (
          <span className={cn('flex items-center gap-1', overdue && 'text-destructive')}>
            <IconCalendar className="size-3.5" />
            {dates.date(deal.closeDate)}
          </span>
        )}
        <span className="ml-auto">
          <MemberAvatars members={assignees} />
        </span>
      </span>
    </>
  );
};

/** The deal's customer and company, each opening in core's panel; above the card's own button. */
export const CardContacts = ({ deal }: { deal: Deal }) =>
  (deal.customerId || deal.companyId) && (
    <span className="relative z-10 flex min-w-0 flex-wrap gap-1">
      {deal.customerId && <Contact type="customer" id={deal.customerId} />}
      {deal.companyId && <Contact type="company" id={deal.companyId} />}
    </span>
  );

export const CARD =
  'flex select-none flex-col gap-2 rounded-lg border bg-background p-3 text-left shadow-xs';

/**
 * A card to drag to another stage or above another card; a click opens the deal. The whole
 * card drags; its button (stretched over the card) opens the deal and takes the keyboard drag,
 * so the contact chips on it stay buttons of their own.
 */
export const DealCard = memo(function DealCard({
  deal,
  labels,
  onOpen,
}: {
  deal: Deal;
  labels: Label[];
  onOpen: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging, active } =
    useDraggable({ id: deal.id });

  const { setNodeRef: dropRef, isOver } = useDroppable({ id: `before:${deal.id}` });

  return (
    <div ref={dropRef} className="relative">
      {isOver && active?.id !== deal.id && (
        <span className="absolute -top-1.5 right-1 left-1 h-0.5 rounded bg-primary" />
      )}
      <div
        ref={setNodeRef}
        {...listeners}
        className={cn(
          CARD,
          'relative w-full cursor-grab transition hover:border-foreground/15 hover:shadow-sm has-[>button:focus-visible]:ring-2 has-[>button:focus-visible]:ring-ring active:cursor-grabbing',
          isDragging && 'border-dashed opacity-40 shadow-none',
        )}
      >
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          onClick={() => onOpen(deal.id)}
          className="flex cursor-grab flex-col gap-2 text-left outline-none after:absolute after:inset-0 after:rounded-lg active:cursor-grabbing"
        >
          <CardBody deal={deal} labels={labels} />
        </button>
        <CardContacts deal={deal} />
      </div>
    </div>
  );
});
