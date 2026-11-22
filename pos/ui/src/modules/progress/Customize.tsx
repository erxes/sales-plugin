import { useAtom } from 'jotai';
import { Grid2x2Icon, GridIcon, PaintbrushIcon, RowsIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { columnNumberAtom, showFilterAtom, showItemsAtom } from '@/store/progress.store';

const COLUMNS = [
  { value: 1, Icon: RowsIcon },
  { value: 2, Icon: Grid2x2Icon },
  { value: 3, Icon: GridIcon },
];

/** How the kitchen screen looks here: the filter, how many columns, and the lines shown. */
export const Customize = () => {
  const [showFilter, setShowFilter] = useAtom(showFilterAtom);
  const [columnNumber, setColumnNumber] = useAtom(columnNumberAtom);
  const [showItems, setShowItems] = useAtom(showItemsAtom);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" className="font-semibold" size="sm" aria-label="Tохируулах">
          <PaintbrushIcon className="h-4 w-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="p-0 text-xs">
        <CardHeader>
          <CardTitle>Tохируулах</CardTitle>
          <CardDescription>Харагдах байдлыг тохируулна уу</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center space-x-2">
            <Switch id="showFilter" checked={showFilter} onCheckedChange={setShowFilter} />
            <Label htmlFor="showFilter" className="pb-0.5 font-semibold">
              Шүүлтүүр харуулах
            </Label>
          </div>
          <div className="space-y-2">
            <Label className="font-semibold">Баганын тоо сонгох</Label>
            <Tabs
              className="w-full"
              value={String(columnNumber)}
              onValueChange={(value) => setColumnNumber(Number(value))}
            >
              <TabsList className="w-full">
                {COLUMNS.map(({ value, Icon }) => (
                  <TabsTrigger key={value} value={String(value)} className="flex-auto">
                    <Icon className="h-5 w-5" />
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </div>
          <div className="flex items-center space-x-2">
            <Switch id="showItems" checked={showItems} onCheckedChange={setShowItems} />
            <Label htmlFor="showItems" className="pb-0.5 font-semibold">
              Захиалсан бүтээгдэхүүнүүд
            </Label>
          </div>
        </CardContent>
      </PopoverContent>
    </Popover>
  );
};
