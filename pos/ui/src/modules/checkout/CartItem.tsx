import { cva } from 'class-variance-authority';
import { useAtomValue, useSetAtom } from 'jotai';
import { ChevronDown, Minus, Plus } from 'lucide-react';
import { m } from 'motion/react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useConfig } from '@/hooks/useConfig';
import { ITEM_STATUS_LABELS } from '@/lib/constants';
import { formatMoney } from '@/lib/money';
import { cn } from '@/lib/utils';
import { type CartItem as Item, updateCartAtom } from '@/store/cart.store';
import { orderTypeAtom } from '@/store/order.store';

const countBtnClass = 'h-7 w-7 rounded-full p-0 bg-amber-400 hover:bg-amber-400/90 text-black';

const statusVariants = cva('h-2 w-2 rounded-sm', {
  variants: { status: { confirm: 'bg-amber-400', done: 'bg-green-400', new: 'bg-zinc-500' } },
  defaultVariants: { status: 'new' },
});

const itemVariants = {
  animate: { opacity: 1, height: 'auto', transition: { opacity: { delay: 0.15, duration: 0.15 } } },
  initial: { opacity: 0, height: 0 },
  exit: { opacity: 0, height: 0, transition: { opacity: { delay: 0, duration: 0.1 } } },
};

/** What pricing plans took off each unit at the last save, as a percent: `−10%`. */
const PlanBadge = ({ item }: { item: Item }) => {
  if (item.planUnitDiscount <= 0 || item.unitPrice <= 0) return null;

  const percent = Math.round((item.planUnitDiscount * 1000) / item.unitPrice) / 10;

  return (
    <span className="ml-1 rounded bg-green-100 px-1 text-[10px] font-semibold text-green-700">
      −{percent}%
    </span>
  );
};

/** The plans that priced the line, each in full on hover. */
const PlanReason = ({ names }: { names: string[] }) => {
  if (!names.length) return null;

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <small className="mt-0.5 block truncate text-[10px] leading-3 text-green-700">
            {names.join(' + ')}
          </small>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs">
          {names.map((name) => (
            <p key={name}>{name}</p>
          ))}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};

/** The line's count: minus, the number, plus. */
const Count = ({ item }: { item: Item }) => {
  const change = useSetAtom(updateCartAtom);
  const { config } = useConfig();
  const { key, name, quantity } = item;

  return (
    <div className="flex w-5/12 items-center justify-end">
      <Button
        className={countBtnClass}
        aria-label="Хасах"
        onClick={() => change({ key, quantity: quantity - 1 })}
      >
        <Minus className="h-3 w-3" strokeWidth={4} />
      </Button>
      <Input
        className="mx-2 w-10 border-none p-1 text-center text-sm font-semibold [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        type="number"
        aria-label={`${name} тоо`}
        value={quantity.toString()}
        onChange={(event) => {
          const value = config.pos.banFractions
            ? Number.parseInt(event.target.value, 10)
            : Number(event.target.value);

          change({ key, quantity: Number.isNaN(value) ? 0 : value });
        }}
      />
      <Button
        className={countBtnClass}
        aria-label="Нэмэх"
        onClick={() => change({ key, quantity: quantity + 1 })}
      >
        <Plus className="h-3 w-3" strokeWidth={4} />
      </Button>
    </div>
  );
};

/** A cart line: take-away, more details, the kitchen status, price and count. */
export const CartItem = ({ item, first }: { item: Item; first: boolean }) => {
  const change = useSetAtom(updateCartAtom);
  const type = useAtomValue(orderTypeAtom);
  const { currency } = useConfig();
  const { key, name, unitPrice, status, isTake, description } = item;

  return (
    <Collapsible className={cn(first && 'bg-primary/10')}>
      <m.div
        variants={itemVariants}
        animate="animate"
        initial="initial"
        exit="exit"
        className="border-b mx-4"
        transition={{ duration: 0.3 }}
      >
        <div className="flex items-stretch overflow-hidden">
          <div className="flex w-1/12 flex-col justify-between pt-4 pb-3">
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Checkbox
                    aria-label="Авч явах"
                    checked={isTake}
                    disabled={type !== 'eat'}
                    onCheckedChange={(checked) => change({ key, isTake: checked === true })}
                  />
                </TooltipTrigger>
                <TooltipContent>
                  <p>Авч явах</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
            <CollapsibleTrigger asChild>
              <Button className="h-6 w-6 p-0" variant="ghost" aria-label="Нэмэлт мэдээлэл">
                <ChevronDown className="h-4 w-4" />
              </Button>
            </CollapsibleTrigger>
          </div>
          <div className="w-7/12 py-4 pl-3 text-sm">
            <small className="block h-8 overflow-hidden leading-4">{name}</small>
            <div className="mt-1 flex items-center">
              <span className={statusVariants({ status })} title={ITEM_STATUS_LABELS[status]} />
              <span className="ml-2 text-xs">{formatMoney(unitPrice, currency)}</span>
              <PlanBadge item={item} />
            </div>
            <PlanReason names={item.planNames} />
          </div>
          <Count item={item} />
        </div>
        <CollapsibleContent className="w-full pb-3 space-y-2">
          <div>
            <Label htmlFor={`description-${key}`}>Тайлбар</Label>
            <Input
              id={`description-${key}`}
              placeholder="Тайлбар бичих"
              value={description}
              onChange={(event) => change({ key, description: event.target.value })}
            />
          </div>
        </CollapsibleContent>
      </m.div>
    </Collapsible>
  );
};
