import { Tabs } from 'erxes-ui';
import { useAtom, useAtomValue } from 'jotai';
import { slotCodeAtom } from '@/store/order.store';
import { selectedTabAtom } from '@/store/ui.store';

export const SelectTab = () => {
  const [selectedTab, setSelectedTab] = useAtom(selectedTabAtom);
  const slot = useAtomValue(slotCodeAtom);

  return (
    <div className="absolute bottom-4 left-1/2 z-10 -translate-x-1/2 rounded-lg shadow-lg">
      <Tabs value={selectedTab} onValueChange={setSelectedTab}>
        <Tabs.List variant="segment" className="flex">
          <Tabs.Trigger variant="segment" value="slots" className="min-w-36 flex-auto">
            Заал{slot ? ` (${slot})` : ''}
          </Tabs.Trigger>
          <Tabs.Trigger variant="segment" value="products" className="min-w-36 flex-auto">
            Бараа
          </Tabs.Trigger>
        </Tabs.List>
      </Tabs>
    </div>
  );
};
