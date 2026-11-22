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
import type { PricedLine } from '@/hooks/useCartPrices';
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

/**
 * The line's price after what priced it for the order, a coupon, struck through from its list price
 * with the percent and why; the cashier's own discount shows on the order instead.
 */
const LinePrice = ({ unitPrice, line }: { unitPrice: number; line: PricedLine | undefined }) => {
  const { currency } = useConfig();
  const given = (line?.discounts ?? []).filter((one) => one.kind !== 'direct');

  const percent = Math.min(
    100,
    given.reduce((sum, one) => sum + one.percent, 0),
  );

  if (!percent) return <span className="ml-2 text-xs">{formatMoney(unitPrice, currency)}</span>;

  return (
    <>
      <span className="ml-2 text-xs">
        {formatMoney(Math.round((unitPrice * (100 - percent)) / 100), currency)}
      </span>
      <s className="ml-1 text-[10px] text-muted-foreground">{formatMoney(unitPrice, currency)}</s>
      <span className="ml-1 rounded-sm bg-green-100 px-1 text-[10px] font-semibold text-green-700">
        −{Number(percent.toFixed(1))}%
      </span>
    </>
  );
};

/** The titles of what priced the line for the order. */
const LineReason = ({ line }: { line: PricedLine | undefined }) => {
  const titles = (line?.discounts ?? []).flatMap((one) =>
    one.kind !== 'direct' && one.title ? [one.title] : [],
  );

  if (!titles.length) return null;

  return (
    <small className="mt-0.5 block truncate text-[10px] leading-3 text-green-700">
      {titles.join(', ')}
    </small>
  );
};

/** A cart line: take-away, more details, the kitchen status, price and count. */
export const CartItem = ({
  item,
  line,
  first,
}: {
  item: Item;
  line: PricedLine | undefined;
  first: boolean;
}) => {
  const change = useSetAtom(updateCartAtom);
  const type = useAtomValue(orderTypeAtom);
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
              <LinePrice unitPrice={unitPrice} line={line} />
            </div>
            <LineReason line={line} />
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
