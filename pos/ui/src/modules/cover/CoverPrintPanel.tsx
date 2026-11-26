import { useQuery } from '@tanstack/react-query';
import { PrinterIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { orpc } from '@/lib/orpc';
import { PrintPortal } from '@/modules/receipt/PrintPortal';
import { RecordSidePanel } from '@/modules/record-side-panel/RecordSidePanel';
import { usePanelWidth } from '@/modules/record-side-panel/panelWidth';
import { CoverReceipt } from './CoverReceipt';

const footerButtonClass = 'h-8 gap-1.5 rounded px-3 text-[13px] font-medium';

/** The confirmed cash-up's receipt as paper in the side panel, printed from its footer. */
export const CoverPrintPanel = ({ id, onClose }: { id: string; onClose: () => void }) => {
  const mobile = useMediaQuery('(max-width: 767px)');
  const [width, setWidth] = usePanelWidth('pos_cover_print_panel_width');
  const [printing, setPrinting] = useState(false);
  const { data: cover, error } = useQuery(orpc.covers.detail.queryOptions({ input: { id } }));

  return (
    <RecordSidePanel
      width={width}
      onWidthChange={mobile ? undefined : setWidth}
      expanded={mobile || undefined}
      expandable={false}
    >
      <RecordSidePanel.Header
        avatar={
          <span className="flex size-7 flex-none items-center justify-center rounded-full bg-muted text-muted-foreground">
            <PrinterIcon className="size-4" aria-hidden="true" />
          </span>
        }
        title="Хаалтын баримт"
        onClose={onClose}
      />
      <div className="min-h-0 flex-1 overflow-y-auto bg-sidebar px-4 py-6">
        {error && (
          <p role="alert" className="text-center text-[13px] text-destructive">
            {error.message}
          </p>
        )}
        {!error && (
          <div className="mx-auto w-fit rounded-lg bg-white p-2 text-black shadow-sm">
            {cover ? <CoverReceipt cover={cover} /> : <Skeleton className="h-96 w-[72mm]" />}
          </div>
        )}
      </div>
      <div className="flex h-14 flex-none items-center justify-end gap-2 border-t bg-background px-5">
        <Button type="button" variant="outline" className={footerButtonClass} onClick={onClose}>
          Болих
        </Button>
        <Button
          type="button"
          className={footerButtonClass}
          disabled={!cover}
          onClick={() => setPrinting(true)}
        >
          <PrinterIcon className="size-4" />
          Хэвлэх
        </Button>
      </div>
      {printing && cover && (
        <PrintPortal onDone={() => setPrinting(false)}>
          <CoverReceipt cover={cover} />
        </PrintPortal>
      )}
    </RecordSidePanel>
  );
};
