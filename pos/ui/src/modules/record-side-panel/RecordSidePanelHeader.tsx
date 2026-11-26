import { MaximizeIcon, MinimizeIcon, XIcon } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { usePanelExpansion } from './PanelExpansion';

const isExpandShortcut = (event: KeyboardEvent) =>
  !event.defaultPrevented &&
  !event.repeat &&
  event.key === 'Enter' &&
  event.shiftKey &&
  (event.ctrlKey || event.metaKey) &&
  !event.altKey;

const isInField = (target: EventTarget | null) =>
  target instanceof Element &&
  Boolean(
    target.closest(
      'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="dialog"], [role="menu"]',
    ),
  );

/** Ctrl/⌘ + Shift + Enter expands or shrinks the panel, outside a field or a dialog. */
const useExpandShortcut = (toggle: (() => void) | undefined) => {
  useEffect(() => {
    if (!toggle) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (!isExpandShortcut(event) || isInField(event.target)) return;

      event.preventDefault();
      toggle();
    };

    document.addEventListener('keydown', onKeyDown);

    return () => document.removeEventListener('keydown', onKeyDown);
  }, [toggle]);
};

/** The panel's title bar: its avatar, title, actions, and the expand and close buttons. */
export const RecordSidePanelHeader = ({
  className,
  avatar,
  title,
  actions,
  onClose,
}: {
  className?: string;
  avatar?: ReactNode;
  title: ReactNode;
  actions?: ReactNode;
  onClose?: () => void;
}) => {
  const { expanded, toggle } = usePanelExpansion();
  const expandLabel = expanded ? 'Жижигрүүлэх' : 'Томруулах';

  useExpandShortcut(toggle);

  return (
    <div
      className={cn(
        'box-content flex h-10 flex-none items-center gap-1 border-b bg-sidebar px-2',
        className,
      )}
    >
      {avatar}
      <div className="min-w-0 flex-1 truncate px-1 text-sm font-medium">{title}</div>
      {actions && <div className="flex flex-none items-center gap-1">{actions}</div>}
      {toggle && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7"
          onClick={toggle}
          title={`${expandLabel} (Ctrl/⌘ + Shift + Enter)`}
          aria-label={expandLabel}
          aria-expanded={expanded}
          aria-keyshortcuts="Control+Shift+Enter Meta+Shift+Enter"
        >
          {expanded ? <MinimizeIcon className="size-4" /> : <MaximizeIcon className="size-4" />}
        </Button>
      )}
      {onClose && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7"
          onClick={onClose}
          title="Хаах"
          aria-label="Хаах"
        >
          <XIcon className="size-4" />
        </Button>
      )}
    </div>
  );
};
