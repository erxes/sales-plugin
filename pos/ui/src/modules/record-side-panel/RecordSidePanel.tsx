import { useMemo, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { PanelExpansionContext } from './PanelExpansion';
import { clampWidth, SIDE_PANEL_WIDTH } from './panelWidth';
import { RecordSidePanelHeader } from './RecordSidePanelHeader';
import { RecordSidePanelResizeHandle } from './RecordSidePanelResizeHandle';
import { RecordSidePanelTabs, type RecordSidePanelTabsProps } from './RecordSidePanelTabs';

/**
 * A record's panel on the right of its list. With `onWidthChange` its edge resizes it; expanded,
 * it fills the screen (`viewport`) or the page beside the list (`page`).
 */
const RecordSidePanelRoot = ({
  className,
  width = SIDE_PANEL_WIDTH.default,
  maxWidth = SIDE_PANEL_WIDTH.max,
  onWidthChange,
  expanded: controlledExpanded,
  expandedMode = 'viewport',
  onExpandedChange,
  expandable = true,
  children,
}: {
  className?: string;
  width?: number;
  maxWidth?: number;
  onWidthChange?: (width: number) => void;
  expanded?: boolean;
  expandedMode?: 'viewport' | 'page';
  onExpandedChange?: (expanded: boolean) => void;
  expandable?: boolean;
  children: ReactNode;
}) => {
  const [ownExpanded, setOwnExpanded] = useState(false);
  const expanded = controlledExpanded ?? ownExpanded;
  const upperBound = Math.max(SIDE_PANEL_WIDTH.min, maxWidth);
  const panelWidth = clampWidth(width, SIDE_PANEL_WIDTH.min, upperBound);

  const expansion = useMemo(() => {
    const toggle = () => {
      setOwnExpanded(!expanded);
      onExpandedChange?.(!expanded);
    };

    return { expanded, toggle: expandable ? toggle : undefined };
  }, [expanded, expandable, onExpandedChange]);

  return (
    <PanelExpansionContext value={expansion}>
      <aside
        data-record-side-panel
        data-expanded={expanded || undefined}
        style={{ width: expanded ? '100%' : panelWidth }}
        className={cn(
          'relative flex min-h-0 max-w-full flex-none flex-col border-l bg-background',
          expanded &&
            (expandedMode === 'page'
              ? 'relative h-full min-w-0 flex-1 border-l-0'
              : 'fixed inset-0 z-40 h-svh border-l-0'),
          !expanded &&
            'animate-in fade-in-0 slide-in-from-right-8 duration-200 ease-out motion-reduce:animate-none',
          className,
        )}
      >
        {onWidthChange && !expanded && (
          <RecordSidePanelResizeHandle
            width={panelWidth}
            maxWidth={upperBound}
            onWidthChange={onWidthChange}
          />
        )}
        {children}
      </aside>
    </PanelExpansionContext>
  );
};

/** A header over the tabs; the overview is the `detail` or `overview` tab unless one is named. */
const RecordSidePanelLayout = ({
  header,
  overviewTab,
  ...props
}: RecordSidePanelTabsProps & { header?: ReactNode }) => {
  const overview =
    overviewTab ??
    props.tabs.find((tab) => tab.value === 'detail' || tab.value === 'overview')?.value;

  return (
    <>
      {header}
      <RecordSidePanelTabs {...props} overviewTab={overview} />
    </>
  );
};

export const RecordSidePanel = Object.assign(RecordSidePanelRoot, {
  Header: RecordSidePanelHeader,
  Layout: RecordSidePanelLayout,
  Tabs: RecordSidePanelTabs,
});
