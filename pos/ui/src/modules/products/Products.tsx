import { useAtomValue, useSetAtom } from 'jotai';
import { Image } from '@/components/ui/image';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useConfig } from '@/hooks/useConfig';
import { useRemainders } from '@/hooks/useRemainders';
import { formatMoney } from '@/lib/money';
import type { Product } from '@/lib/types';
import { cn } from '@/lib/utils';
import { addToCartAtom } from '@/store/cart.store';
import { activeCategoryAtom, modeAtom, searchAtom, toggleRemainderAtom } from '@/store/ui.store';
import { filterProducts } from './catalog';
import { type Kept, Remainder } from './Remainder';

const label = (product: Product) =>
  product.code ? `${product.code} - ${product.name}` : product.name;

/** A product card of the main layout: picture, name and price; a click adds one to the cart. */
const ProductItem = ({ product, kept }: { product: Product; kept?: Kept }) => {
  const addToCart = useSetAtom(addToCartAtom);
  const { config, currency } = useConfig();

  return (
    <button
      type="button"
      className={cn(
        'relative rounded-lg border p-3 text-center',
        config.pos.checkRemainder && kept?.remainder === 0 && 'opacity-70',
      )}
      onClick={() => addToCart(product)}
    >
      <div className="relative mb-3 aspect-[4/3] w-full">
        <Image alt="" className="object-contain px-3" />
      </div>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <div className="mb-1 h-8 overflow-hidden text-ellipsis text-sm leading-4">
              <small>{label(product)}</small>
            </div>
          </TooltipTrigger>
          <TooltipContent>
            <div>{label(product)}</div>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <div className="flex items-center justify-between gap-2 text-left">
        <p className="font-extrabold">
          {formatMoney(product.price, currency)} <Remainder kept={kept} />
        </p>
      </div>
    </button>
  );
};

/** A product card of the coffee shop layout: bigger, with its description. */
const CoffeeShopItem = ({ product }: { product: Product }) => {
  const addToCart = useSetAtom(addToCartAtom);
  const { currency } = useConfig();

  return (
    <button
      type="button"
      className="relative flex flex-col rounded-md border p-4 text-left"
      onClick={() => addToCart(product)}
    >
      <div className="relative mb-3 aspect-square w-full overflow-hidden rounded-md bg-neutral-50">
        <Image alt="" className="object-cover" />
      </div>
      <div className="flex-auto">
        <h3 className="text-sm font-semibold leading-none tracking-tight">{product.name}</h3>
        {product.description && (
          <p className="mt-1 line-clamp-2 text-xs text-slate-500">{product.description}</p>
        )}
      </div>
      <div className="mt-2 font-extrabold">{formatMoney(product.price, currency)}</div>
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

  const products = filterProducts(config, category, search).filter(
    (product) => !onlyInStock || (remainders.byProduct.get(product.id)?.remainder ?? 0) > 0,
  );

  if (!products.length) {
    return (
      <div className="flex flex-auto items-center justify-center text-black/60">
        Бараа олдсонгүй
      </div>
    );
  }

  return (
    <ScrollArea className="w-full md:pr-3">
      <div
        className={cn(
          'grid gap-x-2 gap-y-3',
          mode === 'coffee-shop' ? 'grid-cols-3' : 'grid-cols-2 md:grid-cols-4',
        )}
      >
        {products.map((product) =>
          mode === 'coffee-shop' ? (
            <CoffeeShopItem key={product.id} product={product} />
          ) : (
            <ProductItem
              key={product.id}
              product={product}
              kept={remainders.shown ? remainders.byProduct.get(product.id) : undefined}
            />
          ),
        )}
      </div>
    </ScrollArea>
  );
};
