import { useAtom } from 'jotai';
import { Columns2Icon, Columns3Icon, PaintbrushIcon, RectangleHorizontalIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { columnNumberAtom, showFilterAtom, showItemsAtom } from '@/store/progress.store';

const LABEL = 'Тохируулах';

const COLUMNS = [
  { value: 1, Icon: RectangleHorizontalIcon },
  { value: 2, Icon: Columns2Icon },
  { value: 3, Icon: Columns3Icon },
];

const Setting = ({
  id,
  label,
  checked,
  onCheckedChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) => (
  <div className="flex items-center justify-between gap-3">
    <Label htmlFor={id} className="text-[13px] font-medium">
      {label}
    </Label>
    <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
  </div>
);

/** How the kitchen screen looks here: the filter, how many columns, and the lines shown. */
export const Customize = () => {
  const [showFilter, setShowFilter] = useAtom(showFilterAtom);
  const [columnNumber, setColumnNumber] = useAtom(columnNumberAtom);
  const [showItems, setShowItems] = useAtom(showItemsAtom);

  return (
    <Popover>
      <TooltipProvider>
        <Tooltip delayDuration={0}>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8 flex-none" aria-label={LABEL}>
                <PaintbrushIcon className="size-4" />
              </Button>
            </PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent>{LABEL}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <PopoverContent align="end" className="w-72 space-y-4 p-4">
        <div>
          <p className="text-sm font-semibold">{LABEL}</p>
          <p className="text-[13px] text-muted-foreground">Харагдах байдлыг тохируулна уу</p>
        </div>
        <Setting
          id="progress-show-filter"
          label="Шүүлтүүр харуулах"
          checked={showFilter}
          onCheckedChange={setShowFilter}
        />
        <div className="space-y-2">
          <Label className="text-[13px] font-medium">Баганын тоо</Label>
          <Tabs
            value={String(columnNumber)}
            onValueChange={(value) => setColumnNumber(Number(value))}
          >
            <TabsList className="w-full">
              {COLUMNS.map(({ value, Icon }) => (
                <TabsTrigger
                  key={value}
                  value={String(value)}
                  className="flex-auto"
                  aria-label={`${value} багана`}
                >
                  <Icon className="size-4" />
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
        <Setting
          id="progress-show-items"
          label="Захиалсан бүтээгдэхүүнүүд"
          checked={showItems}
          onCheckedChange={setShowItems}
        />
      </PopoverContent>
    </Popover>
  );
};
