import { useAtomValue } from 'jotai';
import { PackageIcon } from 'lucide-react';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useLiveOrders } from '@/hooks/useLiveOrders';
import { ACTIVE_STATUSES } from '@/lib/constants';
import { HeaderLayout, HeaderTitle } from '@/modules/header/HeaderLayout';
import { OrdersFilter } from '@/modules/history/OrdersFilter';
import { PROGRESS_FILTER_ID, showFilterAtom } from '@/store/progress.store';
import { ActiveOrders } from './ActiveOrders';
import { Customize } from './Customize';
import { DoneOrders } from './DoneOrders';

/**
 * The kitchen screen: the ready orders across its header, an optional filter, and the orders to
 * make, live from every till.
 */
export const ProgressPage = () => {
  useLiveOrders();

  const showFilter = useAtomValue(showFilterAtom);

  return (
    <>
      <HeaderLayout>
        <HeaderTitle href="/progress" Icon={PackageIcon}>
          Бэлтгэл
        </HeaderTitle>
        <span className="h-5 w-px flex-none bg-border" aria-hidden />
        <DoneOrders />
        <Customize />
      </HeaderLayout>
      <div className="flex-auto overflow-hidden bg-surface">
        <ScrollArea className="h-full">
          {showFilter && (
            <div className="px-4 pt-3">
              <OrdersFilter
                id={PROGRESS_FILTER_ID}
                sessionKey={PROGRESS_FILTER_ID}
                statuses={ACTIVE_STATUSES}
              />
            </div>
          )}
          <ActiveOrders />
        </ScrollArea>
      </div>
    </>
  );
};
