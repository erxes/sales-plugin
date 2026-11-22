import { useAtom, useSetAtom } from 'jotai';
import { SettingsIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import { cartChangedAtom } from '@/store/cart.store';
import { descriptionAtom, dueAtAtom, isPreAtom } from '@/store/order.store';
import { DirectDiscount } from './DirectDiscount';

/** The order's note, pre-order date and the cashier's discount. */
export const OrderSettings = () => {
  const [description, setDescription] = useAtom(descriptionAtom);
  const [isPre, setIsPre] = useAtom(isPreAtom);
  const [dueAt, setDueAt] = useAtom(dueAtAtom);
  const setChanged = useSetAtom(cartChangedAtom);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          size="icon"
          variant="outline"
          className="h-11 w-11 flex-none"
          aria-label="Нэмэлт тохиргоо"
        >
          <SettingsIcon className="h-5 w-5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-96 space-y-3" align="start">
        <div className="space-y-1">
          <Label htmlFor="order-description">Тайлбар</Label>
          <Textarea
            id="order-description"
            value={description}
            onChange={(event) => {
              setDescription(event.target.value);
              setChanged(true);
            }}
          />
        </div>
        <div className="flex items-center gap-2">
          <Checkbox
            id="order-pre"
            checked={isPre}
            onCheckedChange={(checked) => {
              setIsPre(checked === true);
              setChanged(true);
            }}
          />
          <Label htmlFor="order-pre">Урьдчилсан захиалга</Label>
        </div>
        {isPre && (
          <div className="space-y-1">
            <Label htmlFor="order-due">Хүргэх огноо</Label>
            <Input
              id="order-due"
              type="datetime-local"
              value={dueAt}
              onChange={(event) => {
                setDueAt(event.target.value);
                setChanged(true);
              }}
            />
          </div>
        )}
        <DirectDiscount />
      </PopoverContent>
    </Popover>
  );
};
