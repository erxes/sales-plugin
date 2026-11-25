import { useAtomValue, useSetAtom } from 'jotai';
import { PackageSearchIcon } from 'lucide-react';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useConfig } from '@/hooks/useConfig';
import { useRemainders } from '@/hooks/useRemainders';
import { formatMoney } from '@/lib/money';
import type { Product } from '@/lib/types';
import { cn } from '@/lib/utils';
import { addToCartAtom, cartAtom } from '@/store/cart.store';
import { activeCategoryAtom, modeAtom, searchAtom, toggleRemainderAtom } from '@/store/ui.store';
import { filterProducts } from './catalog';
import { type Kept, Remainder } from './Remainder';

/** Up to two letters of the name: the picture's stand-in until products carry images. */
const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join('');

/** How many of each product the cart holds, so each card shows its own count. */
const useInCart = () => {
  const cart = useAtomValue(cartAtom);
  const counts = new Map<string, number>();

  for (const item of cart)
    counts.set(item.productId, (counts.get(item.productId) ?? 0) + item.quantity);

  return counts;
};

const Picture = ({ name, inCart, soldOut }: { name: string; inCart: number; soldOut: boolean }) => (
  <div className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-lg bg-muted">
    <span className="text-3xl font-black tracking-tight text-muted-foreground/70" aria-hidden>
      {initialsOf(name)}
    </span>
    {inCart > 0 && (
      <span className="absolute right-2 top-2 flex h-7 min-w-7 items-center justify-center rounded-full bg-primary px-2 text-sm font-bold text-primary-foreground tabular-nums shadow-sm">
        <span className="sr-only">Сагсанд </span>
        {inCart}
      </span>
    )}
    {soldOut && (
      <span className="absolute inset-x-2 bottom-2 rounded-md bg-background/95 py-1 text-center text-xs font-bold text-destructive">
        Дууссан
      </span>
    )}
  </div>
);

/**
 * A product card of the main layout: picture, name, code and price; a click adds one to the cart.
 * The badge counts what the cart already holds, and a product the till may not sell (stock
 * checked, none left) says so.
 */
const ProductItem = ({
  product,
  kept,
  inCart,
}: {
  product: Product;
  kept?: Kept;
  inCart: number;
}) => {
  const addToCart = useSetAtom(addToCartAtom);
  const { config, currency } = useConfig();
  const soldOut = config.pos.checkRemainder && kept?.remainder === 0;

  return (
    <button
      type="button"
      title={product.code ? `${product.code} · ${product.name}` : product.name}
      className={cn(
        'group flex flex-col rounded-xl border bg-card p-2 text-left transition-[border-color,box-shadow,transform] duration-150 hover:border-primary/40 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.98]',
        inCart > 0 && 'border-primary/50',
        soldOut && 'opacity-75',
      )}
      onClick={() => addToCart(product)}
    >
      <Picture name={product.name} inCart={inCart} soldOut={soldOut} />
      <div className="flex flex-auto flex-col px-1 pt-2">
        <p className="line-clamp-2 min-h-10 text-sm font-semibold leading-5">{product.name}</p>
        {product.code && <p className="truncate text-xs text-muted-foreground">{product.code}</p>}
        <div className="mt-auto flex items-baseline justify-between gap-2 pt-2">
          <span className="text-base font-extrabold tabular-nums">
            {formatMoney(product.price, currency)}
          </span>
          <Remainder kept={kept} />
        </div>
      </div>
    </button>
  );
};

/** A product card of the coffee shop layout: bigger, with its description. */
const CoffeeShopItem = ({ product, inCart }: { product: Product; inCart: number }) => {
  const addToCart = useSetAtom(addToCartAtom);
  const { currency } = useConfig();

  return (
    <button
      type="button"
      className={cn(
        'flex flex-col rounded-xl border bg-card p-3 text-left transition-[border-color,box-shadow,transform] duration-150 hover:border-primary/40 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.98]',
        inCart > 0 && 'border-primary/50',
      )}
      onClick={() => addToCart(product)}
    >
      <Picture name={product.name} inCart={inCart} soldOut={false} />
      <div className="flex-auto pt-3">
        <h3 className="text-sm font-semibold leading-5">{product.name}</h3>
        {product.description && (
          <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{product.description}</p>
        )}
      </div>
      <div className="mt-2 font-extrabold tabular-nums">{formatMoney(product.price, currency)}</div>
    </button>
  );
};

/** The menu filtered by the category and search. */
export const Products = () => {
  const { config } = useConfig();
  const mode = useAtomValue(modeAtom);
  const category = useAtomValue(activeCategoryAtom);
  const search = useAtomValue(searchAtom);
  const onlyInStock = useAtomValue(toggleRemainderAtom);
  const remainders = useRemainders();
  const inCart = useInCart();

  const products = filterProducts(config, category, search).filter(
    (product) => !onlyInStock || (remainders.byProduct.get(product.id)?.remainder ?? 0) > 0,
  );

  if (!products.length) {
    return (
      <div className="flex flex-auto flex-col items-center justify-center gap-2 text-center">
        <PackageSearchIcon
          className="size-10 text-muted-foreground"
          strokeWidth={1.5}
          aria-hidden
        />
        <p className="font-semibold">Бараа олдсонгүй</p>
        <p className="max-w-64 text-sm text-muted-foreground">
          {search
            ? 'Нэр, код эсвэл баркодоо шалгаад дахин хайна уу.'
            : 'Энэ ангилалд бараа алга. Өөр ангилал сонгоно уу.'}
        </p>
      </div>
    );
  }

  return (
    <ScrollArea className="w-full md:pr-3">
      <div
        className={cn(
          'grid gap-3 pb-4',
          mode === 'coffee-shop'
            ? 'grid-cols-[repeat(auto-fill,minmax(200px,1fr))]'
            : 'grid-cols-[repeat(auto-fill,minmax(164px,1fr))]',
        )}
      >
        {products.map((product) =>
          mode === 'coffee-shop' ? (
            <CoffeeShopItem
              key={product.id}
              product={product}
              inCart={inCart.get(product.id) ?? 0}
            />
          ) : (
            <ProductItem
              key={product.id}
              product={product}
              inCart={inCart.get(product.id) ?? 0}
              kept={remainders.shown ? remainders.byProduct.get(product.id) : undefined}
            />
          ),
        )}
      </div>
    </ScrollArea>
  );
};
