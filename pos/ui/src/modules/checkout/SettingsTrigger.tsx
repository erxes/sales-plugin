import { IconAdjustmentsHorizontal, IconAlarm } from '@tabler/icons-react';
import { Button, Collapsible } from 'erxes-ui';
import { useAtomValue } from 'jotai';
import { isPreAtom } from '@/store/order.store';

export const SettingsTrigger = () => {
  const isPre = useAtomValue(isPreAtom);

  return (
    <Collapsible.Trigger
      render={
        <Button
          variant="outline"
          size="icon"
          tone={isPre ? 'primary' : 'muted'}
          aria-label="Нэмэлт мэдээлэл"
          className="size-9 flex-none"
        />
      }
    >
      {isPre ? <IconAlarm aria-label="Урьдчилсан захиалга" /> : <IconAdjustmentsHorizontal />}
    </Collapsible.Trigger>
  );
};
