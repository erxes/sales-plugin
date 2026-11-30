import { IconBrush } from '@tabler/icons-react';
import { Button, IconTip, Label, Popover, Switch } from 'erxes-ui';
import { useAtom } from 'jotai';
import { showFilterAtom } from '@/store/progress.store';

const LABEL = 'Тохируулах';

export const Customize = () => {
  const [showFilter, setShowFilter] = useAtom(showFilterAtom);

  return (
    <Popover>
      <IconTip label={LABEL}>
        <Popover.Trigger
          aria-label={LABEL}
          render={<Button variant="ghost" size="icon" className="flex-none" />}
        >
          <IconBrush aria-hidden />
        </Popover.Trigger>
      </IconTip>
      <Popover.Content align="end" className="w-72">
        <div className="flex flex-col gap-4">
          <div>
            <p className="text-sm font-semibold">{LABEL}</p>
            <p className="text-sm text-muted-foreground">Харагдах байдлыг тохируулна уу</p>
          </div>
          <div className="flex items-center justify-between gap-3">
            <Label variant="plain" htmlFor="progress-show-filter">
              Шүүлтүүр харуулах
            </Label>
            <Switch
              id="progress-show-filter"
              checked={showFilter}
              onCheckedChange={setShowFilter}
            />
          </div>
        </div>
      </Popover.Content>
    </Popover>
  );
};
