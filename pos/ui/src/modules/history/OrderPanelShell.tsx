import type { ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { RecordSidePanel } from '@/modules/record-side-panel/RecordSidePanel';
import { usePanelWidth } from '@/modules/record-side-panel/panelWidth';

/** An order's side panel, as wide as the cashier left it; on a narrow screen it fills it. */
export const OrderPanelShell = ({ children }: { children: ReactNode }) => {
  const narrow = useMediaQuery('(max-width: 767px)');
  const [width, setWidth] = usePanelWidth('pos_order_detail_panel_width');

  return (
    <RecordSidePanel
      width={width}
      onWidthChange={narrow ? undefined : setWidth}
      expanded={narrow || undefined}
      expandable={false}
    >
      {children}
    </RecordSidePanel>
  );
};

/** Grey rows while the order loads. */
export const PanelLoading = () => (
  <div className="flex flex-col gap-2 p-3">
    {Array.from({ length: 6 }, (_, index) => (
      <Skeleton key={index} className="h-7 w-full" />
    ))}
  </div>
);

/** An order panel's round icon, before its title. */
export const PanelAvatar = ({ children }: { children: ReactNode }) => (
  <span className="flex size-7 flex-none items-center justify-center rounded-full bg-muted text-muted-foreground">
    {children}
  </span>
);
