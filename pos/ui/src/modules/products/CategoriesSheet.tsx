import { useAtom, useAtomValue } from 'jotai';
import { MenuIcon, Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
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

/** The category button: opens the tree, and says how many products the filter shows. */
export const ProductCategories = () => {
  const { config } = useConfig();
  const active = useAtomValue(activeCategoryAtom);
  const search = useAtomValue(searchAtom);
  const [open, setOpen] = useState(false);
  const name = config.categories.find((category) => category.id === active)?.name;
  const count = filterProducts(config, active, search).length;

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button className="my-2 mr-2 font-bold whitespace-nowrap" size="sm">
          <MenuIcon className="h-4 w-4 mr-1" strokeWidth={3} />
          {name ?? 'Ангилал'}
          {Boolean(count) && <span className="pl-1">({count})</span>}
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

/** The POS's first categories as quick buttons. */
export const InitialCategories = () => {
  const { config } = useConfig();
  const [active, setActive] = useAtom(activeCategoryAtom);

  const initial = config.categories.filter((category) =>
    config.pos.initialCategoryIds.includes(category.id),
  );

  if (!initial.length) return null;

  return (
    <div className="flex gap-2 overflow-x-auto scrollbar-hide">
      {initial.map((category) => (
        <Button
          key={category.id}
          variant={active === category.id ? 'default' : 'outline'}
          size="sm"
          className={
            active === category.id
              ? 'my-2 whitespace-nowrap font-bold'
              : 'my-2 whitespace-nowrap font-bold text-black/75'
          }
          onClick={() => setActive(active === category.id ? null : category.id)}
        >
          {category.name}
        </Button>
      ))}
    </div>
  );
};
