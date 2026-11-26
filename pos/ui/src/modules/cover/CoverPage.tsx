import { PlusIcon, TimerResetIcon } from 'lucide-react';
import { useState } from 'react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useQueryState } from '@/hooks/useQueryState';
import { HeaderLayout, HeaderTitle } from '@/modules/header/HeaderLayout';
import { CoverPrintPanel } from './CoverPrintPanel';
import { CoverRecord, NEW_COVER } from './CoverRecord';
import { CoversFilter } from './CoversFilter';
import { CoverTable } from './CoverTable';
import { useCoverList } from './useCoverList';

/**
 * The cash-ups in a record table with their filters; `?id=` opens one in the side panel to count
 * (`new` for a new one), and a confirmed one's receipt opens there to print.
 */
export const CoverPage = () => {
  const { covers, loading, hasMore, loadMore } = useCoverList();
  const [coverId, setCoverId] = useQueryState('id', z.string().min(1));
  const [printId, setPrintId] = useState<string | null>(null);

  const open = (id: string) => {
    setPrintId(null);
    setCoverId(id);
  };

  const print = (id: string) => {
    setCoverId(null);
    setPrintId(id);
  };

  return (
    <>
      <HeaderLayout>
        <HeaderTitle href="/cover" Icon={TimerResetIcon}>
          Хаалт
        </HeaderTitle>
      </HeaderLayout>
      <div className="flex min-h-0 flex-auto overflow-hidden bg-background">
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="flex min-h-10 flex-none items-center gap-3 border-b bg-background px-4 py-1 md:pl-6 md:pr-4">
            <CoversFilter>
              <div className="h-7 whitespace-nowrap text-[13px] font-medium leading-7 text-muted-foreground">
                {loading ? (
                  <Skeleton className="mt-1.5 inline-block h-4 w-20" />
                ) : (
                  `${covers.length}${hasMore ? '+' : ''} хаалт олдлоо`
                )}
              </div>
            </CoversFilter>
            <Button
              type="button"
              onClick={() => open(NEW_COVER)}
              className="ml-auto h-7 flex-none gap-1.5 rounded px-2.5 text-[13px] font-medium"
            >
              <PlusIcon className="size-4" aria-hidden="true" />
              Хаалт нэмэх
            </Button>
          </div>
          <div className="min-h-0 flex-auto pb-3 pl-1 pt-3 md:pl-3 md:pr-1">
            <CoverTable
              covers={covers}
              loading={loading}
              hasMore={hasMore}
              onLoadMore={loadMore}
              onOpen={open}
              onPrint={print}
            />
          </div>
        </div>
        {coverId && (
          <CoverRecord key={coverId} id={coverId} mode="panel" onClose={() => setCoverId(null)} />
        )}
        {!coverId && printId && (
          <CoverPrintPanel key={printId} id={printId} onClose={() => setPrintId(null)} />
        )}
      </div>
    </>
  );
};
