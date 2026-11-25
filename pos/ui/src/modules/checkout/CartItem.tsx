import { cva } from 'class-variance-authority';
import { useAtomValue, useSetAtom } from 'jotai';
import { MessageSquareTextIcon, Minus, Plus } from 'lucide-react';
import { m } from 'motion/react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import type { PricedLine } from '@/hooks/useCartPrices';
import { useConfig } from '@/hooks/useConfig';
import { ITEM_STATUS_LABELS } from '@/lib/constants';
import { formatMoney } from '@/lib/money';
import { menuOf } from '@/modules/products/catalog';
import { cn } from '@/lib/utils';
import { type CartItem as Item, updateCartAtom } from '@/store/cart.store';
import { orderTypeAtom } from '@/store/order.store';
import { LinePrice, LineReason } from './LinePrice';

const stepClass =
  'size-9 rounded-md border bg-background p-0 text-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary';

const statusVariants = cva('size-2 flex-none rounded-full', {
  variants: { status: { confirm: 'bg-amber-500', done: 'bg-success', new: 'bg-zinc-400' } },
  defaultVariants: { status: 'new' },
});

const itemVariants = {
  animate: { opacity: 1, height: 'auto', transition: { opacity: { delay: 0.15, duration: 0.15 } } },
  initial: { opacity: 0, height: 0 },
  exit: { opacity: 0, height: 0, transition: { opacity: { delay: 0, duration: 0.1 } } },
};

/** The line's count: minus, the number, plus. */
const Count = ({ item, label }: { item: Item; label: string }) => {
  const change = useSetAtom(updateCartAtom);
  const { config } = useConfig();
  const { key, quantity } = item;

  return (
    <div className="flex flex-none items-center gap-1">
      <Button
        className={stepClass}
        aria-label={`${label}: нэгийг хасах`}
        onClick={() => change({ key, quantity: quantity - 1 })}
      >
        <Minus className="size-4" strokeWidth={2.5} />
      </Button>
      <Input
        className="h-9 w-12 border-none p-1 text-center text-base font-bold tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        type="number"
        aria-label={`${label}: тоо`}
        value={quantity.toString()}
        onChange={(event) => {
          const value = config.pos.banFractions
            ? Number.parseInt(event.target.value, 10)
            : Number(event.target.value);

          change({ key, quantity: Number.isNaN(value) ? 0 : value });
        }}
      />
      <Button
        className={stepClass}
        aria-label={`${label}: нэгийг нэмэх`}
        onClick={() => change({ key, quantity: quantity + 1 })}
      >
        <Plus className="size-4" strokeWidth={2.5} />
      </Button>
    </div>
  );
};

/** Under a line: take-away (eating in only), the note's toggle, and the count. */
const LineControls = ({ item, label }: { item: Item; label: string }) => {
  const change = useSetAtom(updateCartAtom);
  const type = useAtomValue(orderTypeAtom);

  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
      <div className="flex items-center gap-1">
        {type === 'eat' && (
          <label className="flex h-9 cursor-pointer items-center gap-2 rounded-md px-2 text-xs font-semibold whitespace-nowrap hover:bg-muted">
            <Checkbox
              checked={item.isTake}
              onCheckedChange={(checked) => change({ key: item.key, isTake: checked === true })}
            />
            Авч явах
          </label>
        )}
        <CollapsibleTrigger asChild>
          <Button
            variant="ghost"
            className="h-9 gap-1.5 px-2 text-xs font-semibold whitespace-nowrap"
          >
            <MessageSquareTextIcon className="size-4" aria-hidden />
            {item.description ? 'Тайлбартай' : 'Тайлбар'}
          </Button>
        </CollapsibleTrigger>
      </div>
      <div className="ml-auto">
        <Count item={item} label={label} />
      </div>
    </div>
  );
};

/**
 * A cart line: the product's name and code, its price and the line's total, the count, and under
 * it take-away and a note for the kitchen. The newest line is tinted.
 */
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
  const { config, currency } = useConfig();
  const { key, productId, name, unitPrice, quantity, status, description } = item;
  const product = menuOf(config).find((one) => one.id === productId);
  const shown = product?.name ?? name;

  const lineTotal = line
    ? Math.round(line.quantity * line.unitPrice) - line.discount
    : Math.round(quantity * unitPrice);

  return (
    <Collapsible
      defaultOpen={Boolean(description)}
      className={cn('transition-colors', first && 'bg-primary/5')}
    >
      <m.div
        variants={itemVariants}
        animate="animate"
        initial="initial"
        exit="exit"
        className="mx-4 border-b py-3"
        transition={{ duration: 0.3 }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="line-clamp-2 text-sm font-semibold leading-5">{shown}</p>
            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
              <span
                className={statusVariants({ status })}
                title={ITEM_STATUS_LABELS[status]}
                aria-label={ITEM_STATUS_LABELS[status]}
              />
              {product?.code && <span className="truncate">{product.code}</span>}
              <LinePrice unitPrice={line?.unitPrice ?? unitPrice} line={line} />
            </div>
            <LineReason line={line} />
          </div>
          <p className="flex-none text-sm font-bold tabular-nums">
            {formatMoney(lineTotal, currency)}
          </p>
        </div>
        <LineControls item={item} label={shown} />
        <CollapsibleContent className="pt-2">
          <Input
            aria-label={`${shown}: тайлбар`}
            placeholder="Гал тогоонд хэлэх зүйл: сүүгүй, халуун..."
            value={description}
            onChange={(event) => change({ key, description: event.target.value })}
          />
        </CollapsibleContent>
      </m.div>
    </Collapsible>
  );
};
