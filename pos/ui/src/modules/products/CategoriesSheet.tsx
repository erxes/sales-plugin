import { useAtom, useAtomValue } from 'jotai';
import { MenuIcon, Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { useConfig } from '@/hooks/useConfig';
import { activeCategoryAtom, searchAtom } from '@/store/ui.store';
import { categoryTree, filterProducts } from './catalog';

const CategoryTree = ({ onChosen }: { onChosen: () => void }) => {
  const { config } = useConfig();
  const [active, setActive] = useAtom(activeCategoryAtom);
  const [hidden, setHidden] = useState<string[]>([]);
  const tree = categoryTree(config.categories);
  const parents = new Map(config.categories.map((category) => [category.id, category.parentId]));

  const isHidden = (id: string) => {
    for (let parent = parents.get(id); parent; parent = parents.get(parent)) {
      if (hidden.includes(parent)) return true;
    }

    return false;
  };

  return (
    <ScrollArea className="overflow-hidden">
      {tree
        .filter(({ category }) => !isHidden(category.id))
        .map(({ category, depth, hasChildren }) => (
          <div className="flex items-center overflow-hidden" key={category.id}>
            {Array.from({ length: depth }, (_, index) => (
              <div key={index} className="px-3 h-7">
                <p className="border-l h-7" />
              </div>
            ))}
            {hasChildren ? (
              <Button
                className="h-6 w-6 p-0"
                variant="outline"
                aria-label={hidden.includes(category.id) ? 'Дэлгэх' : 'Хураах'}
                onClick={() =>
                  setHidden(
                    hidden.includes(category.id)
                      ? hidden.filter((id) => id !== category.id)
                      : [...hidden, category.id],
                  )
                }
              >
                {hidden.includes(category.id) ? (
                  <Plus className="h-4 w-4" strokeWidth={1.7} />
                ) : (
                  <Minus className="h-4 w-4" strokeWidth={1.7} />
                )}
              </Button>
            ) : (
              <div className="h-7 w-0" />
            )}
            <Button
              variant={active === category.id ? 'default' : 'ghost'}
              size="sm"
              className="h-7 px-2"
              onClick={() => {
                setActive(active === category.id ? null : category.id);
                onChosen();
              }}
            >
              {category.name}
            </Button>
          </div>
        ))}
    </ScrollArea>
  );
};

/** The category button: opens the whole tree; names the chosen category when it has no chip. */
export const ProductCategories = () => {
  const { config } = useConfig();
  const active = useAtomValue(activeCategoryAtom);
  const [open, setOpen] = useState(false);
  const name = config.categories.find((category) => category.id === active)?.name;
  const chipped = quickCategories(config).some((category) => category.id === active);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          variant="outline"
          className="h-10 flex-none gap-1.5 rounded-lg px-3 font-semibold whitespace-nowrap"
        >
          <MenuIcon className="size-4" strokeWidth={2.5} aria-hidden />
          {name && !chipped ? name : 'Ангилал'}
        </Button>
      </SheetTrigger>
      <SheetContent
        side="left"
        className="sm:max-w-md w-full flex flex-col overflow-hidden h-screen p-4 pr-0"
      >
        <SheetTitle className="sr-only">Ангилал</SheetTitle>
        {open && <CategoryTree onChosen={() => setOpen(false)} />}
      </SheetContent>
    </Sheet>
  );
};

/** The chips' categories: the POS's first categories when it names some, else the top ones. */
const quickCategories = (config: ReturnType<typeof useConfig>['config']) => {
  const ids = new Set(config.categories.map((category) => category.id));

  const initial = config.categories.filter((category) =>
    config.pos.initialCategoryIds.includes(category.id),
  );

  return initial.length
    ? initial
    : config.categories.filter((category) => !category.parentId || !ids.has(category.parentId));
};

const chipClass = (on: boolean) =>
  on
    ? 'h-10 flex-none rounded-lg bg-foreground px-4 text-sm font-semibold whitespace-nowrap text-background'
    : 'h-10 flex-none rounded-lg border bg-background px-4 text-sm font-semibold whitespace-nowrap text-foreground hover:bg-muted';

/** All products, then the quick categories as chips, each with how many products it shows. */
export const InitialCategories = () => {
  const { config } = useConfig();
  const search = useAtomValue(searchAtom);
  const [active, setActive] = useAtom(activeCategoryAtom);
  const chips = quickCategories(config);

  return (
    <div
      className="flex min-w-0 gap-2 overflow-x-auto scrollbar-hide"
      role="group"
      aria-label="Ангилал"
    >
      <button
        type="button"
        aria-pressed={active === null}
        className={cn(
          chipClass(active === null),
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
        )}
        onClick={() => setActive(null)}
      >
        Бүгд
        <span className="pl-1.5 font-normal opacity-70 tabular-nums">
          {filterProducts(config, null, search).length}
        </span>
      </button>
      {chips.map((category) => (
        <button
          type="button"
          key={category.id}
          aria-pressed={active === category.id}
          className={cn(
            chipClass(active === category.id),
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
          )}
          onClick={() => setActive(active === category.id ? null : category.id)}
        >
          {category.name}
          <span className="pl-1.5 font-normal opacity-70 tabular-nums">
            {filterProducts(config, category.id, search).length}
          </span>
        </button>
      ))}
    </div>
  );
};
