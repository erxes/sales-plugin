import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  type UniqueIdentifier,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { IconPlus } from '@tabler/icons-react';
import { Button, cn, DragHandle, Input, useSortList, useSortRoleDescription } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';

/** A 6px mouse drag, a held touch, or Space and the arrow keys, as core's sortable lists. */
const useSortSensors = () =>
  useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

/**
 * Rows in a bordered list a member reorders by their handles, as core's Settings › Lead stages
 * has them. `nameOf` gives a row's name for screen readers; `footer` is the last row, such as
 * adding one.
 */
export const SortableList = ({
  ids,
  nameOf,
  onMove,
  footer,
  children,
}: {
  ids: string[];
  nameOf: (id: UniqueIdentifier) => string;
  onMove: (from: number, to: number) => void;
  footer?: ReactNode;
  children: ReactNode;
}) => {
  const sensors = useSortSensors();
  const sortList = useSortList(nameOf);

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;

    onMove(ids.indexOf(String(active.id)), ids.indexOf(String(over.id)));
  };

  return (
    <div className="overflow-hidden rounded-lg border">
      <DndContext
        {...sortList}
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={onDragEnd}
      >
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          {children}
        </SortableContext>
      </DndContext>
      {footer}
    </div>
  );
};

/** One row of a `SortableList`: its drag handle, then `children`; `below` spans under them. */
export const SortableRow = ({
  id,
  label,
  below,
  children,
}: {
  id: string;
  /** The handle's name, such as "Move Won". */
  label: string;
  below?: ReactNode;
  children: ReactNode;
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    attributes: { roleDescription: useSortRoleDescription() },
  });

  return (
    <div
      ref={setNodeRef}
      style={{
        '--sortable-transform': CSS.Transform.toString(transform),
        '--sortable-transition': transition,
      }}
      className={cn(
        'sortable border-b bg-background last:border-b-0',
        isDragging && 'relative z-10 shadow-md',
      )}
    >
      <div className="flex items-start gap-2 px-3 py-2">
        <DragHandle
          type="button"
          className="mt-1.5"
          aria-label={label}
          {...attributes}
          {...listeners}
        />
        {children}
      </div>
      {below}
    </div>
  );
};

/**
 * A `SortableList`'s last row, as core adds a stage: a name typed, then Enter or Add. Enter adds
 * here instead of submitting the settings form around it.
 */
export const AddRow = ({
  placeholder,
  onAdd,
}: {
  placeholder: string;
  onAdd: (name: string) => void;
}) => {
  const { t } = useTranslation('sales');
  const [name, setName] = useState('');

  const add = () => {
    const next = name.trim();

    if (!next) return;

    onAdd(next);
    setName('');
  };

  return (
    <div className="flex items-center gap-2 bg-muted/40 px-3 py-2">
      <Input
        className="h-8 flex-1"
        value={name}
        maxLength={100}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;

          event.preventDefault();
          add();
        }}
      />
      <Button type="button" size="sm" disabled={!name.trim()} onClick={add}>
        <IconPlus />
        {t('add', 'Add')}
      </Button>
    </div>
  );
};
