import { useState, type PointerEvent as ReactPointerEvent } from 'react';
import { clampWidth, SIDE_PANEL_WIDTH } from './panelWidth';

/** The panel's left edge: drag it to resize, double-click it for the default width. */
export const RecordSidePanelResizeHandle = ({
  width,
  maxWidth,
  onWidthChange,
}: {
  width: number;
  maxWidth: number;
  onWidthChange: (width: number) => void;
}) => {
  const [dragging, setDragging] = useState(false);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const panel = event.currentTarget.parentElement;

    if (event.button !== 0 || !panel) return;

    event.preventDefault();

    const startX = event.clientX;
    const startWidth = panel.getBoundingClientRect().width || width;
    const { cursor, userSelect } = document.body.style;
    let nextWidth = startWidth;

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    setDragging(true);

    const move = (moveEvent: PointerEvent) => {
      nextWidth = clampWidth(
        startWidth - (moveEvent.clientX - startX),
        SIDE_PANEL_WIDTH.min,
        maxWidth,
      );
      panel.style.width = `${nextWidth}px`;
    };

    const end = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', end);
      document.removeEventListener('pointercancel', end);
      document.body.style.cursor = cursor;
      document.body.style.userSelect = userSelect;
      setDragging(false);
      onWidthChange(Math.round(nextWidth));
    };

    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', end);
    document.addEventListener('pointercancel', end);
  };

  return (
    <div
      role="separator"
      tabIndex={-1}
      aria-orientation="vertical"
      aria-label="Хэмжээ өөрчлөх"
      aria-valuemin={SIDE_PANEL_WIDTH.min}
      aria-valuemax={maxWidth}
      aria-valuenow={width}
      data-resizing={dragging || undefined}
      onPointerDown={onPointerDown}
      onDoubleClick={() => onWidthChange(SIDE_PANEL_WIDTH.default)}
      className="group absolute inset-y-0 -left-1.5 z-20 flex w-3 cursor-col-resize touch-none items-center justify-center"
    >
      <span className="relative z-10 h-10 w-1 rounded-full bg-border opacity-0 transition group-hover:bg-primary/60 group-hover:opacity-100 group-data-[resizing=true]:bg-primary group-data-[resizing=true]:opacity-100" />
    </div>
  );
};
