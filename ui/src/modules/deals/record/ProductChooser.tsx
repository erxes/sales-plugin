import { IconPlus, IconX } from '@tabler/icons-react';
import { Button, Combobox, Command, useConfirm, useOpenRecord } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CategorySelect } from '~/components/catalogPickers.tsx';
import type { LineProduct } from '~/lib/types.ts';
import { useLoadMore } from '~/lib/useLoadMore.ts';
import { useLineProductPages } from './lineProducts.ts';
import { ProductName } from './ProductSearch.tsx';

/** The most lines one add takes. */
const MOST = 200;

type Adding = {
  dealId: string;
  /** The add is on its way. */
  adding: boolean;
  /** Adds the products, a line each; `done` once they are in. */
  onAdd: (productIds: string[], done: () => void) => void;
};

/** What the search finds, less the picked; a click or Enter picks one. More load on scroll. */
const Found = ({
  dealId,
  search,
  categoryId,
  picked,
  onPick,
}: {
  dealId: string;
  search: string;
  categoryId: string | null;
  picked: LineProduct[];
  onPick: (product: LineProduct) => void;
}) => {
  const { t } = useTranslation('sales');
  const pages = useLineProductPages(dealId, search, categoryId);
  const sentinel = useLoadMore(pages);
  const found = pages.data?.pages.flatMap((page) => page.items) ?? [];
  const pickedIds = new Set(picked.map((product) => product.id));
  const shown = found.filter((product) => !pickedIds.has(product.id));
  // Null when the pipeline narrows the products: core counts only its own matches.
  const total = pages.data?.pages[0]?.totalCount;

  return (
    <section
      aria-label={t('found-products', 'Found products')}
      className="flex min-h-0 flex-col border-b sm:border-r sm:border-b-0"
    >
      {typeof total === 'number' && (
        <p className="px-4 pt-3 text-xs text-muted-foreground">
          {t('product-results', '{{count}} results', {
            defaultValue_one: '{{count}} result',
            count: Math.max(total - (found.length - shown.length), 0),
          })}
        </p>
      )}
      <Command.List className="max-h-none flex-1">
        <Combobox.Empty loading={pages.isFetching}>{t('no-matches', 'No matches')}</Combobox.Empty>
        {shown.map((product) => (
          <Command.Item
            key={product.id}
            value={product.id}
            disabled={picked.length >= MOST}
            onSelect={() => onPick(product)}
          >
            <ProductName product={product} />
            <IconPlus aria-hidden="true" />
          </Command.Item>
        ))}
        {pages.hasNextPage && <div ref={sentinel} className="h-px" />}
      </Command.List>
    </section>
  );
};

/** The picked products; each one's ✕ puts it back in the list. */
const Picked = ({
  picked,
  onRemove,
}: {
  picked: LineProduct[];
  onRemove: (productId: string) => void;
}) => {
  const { t } = useTranslation('sales');

  return (
    <section aria-label={t('picked-products', 'Picked products')} className="flex min-h-0 flex-col">
      <p className="px-4 pt-3 text-xs text-muted-foreground">
        {t('picked-count', '{{count}} picked', { count: picked.length })}
      </p>
      {picked.length > 0 ? (
        <ul className="m-1 flex-1 overflow-y-auto">
          {picked.map((product) => (
            <li key={product.id} className="flex items-center gap-2 py-1 pr-1 pl-2 text-sm">
              <ProductName product={product} />
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('remove-name', 'Remove {{name}}', { name: product.name })}
                onClick={() => onRemove(product.id)}
              >
                <IconX />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="flex flex-1 items-center justify-center p-6 text-center text-xs text-muted-foreground">
          {t('pick-products-hint', 'Pick products from the list to add them all at once.')}
        </p>
      )}
    </section>
  );
};

/**
 * Core's new product draft, which opens over the deal so Back returns to it. Picks left
 * behind are asked about first.
 */
const NewProduct = ({ picked, onLeave }: { picked: number; onLeave: () => void }) => {
  const { t } = useTranslation('sales');
  const { openNew, canOpen } = useOpenRecord();
  const { confirm } = useConfirm();

  if (!canOpen) return null;

  const leave = () => {
    onLeave();
    openNew('core:product');
  };

  return (
    <Button
      variant="ghost"
      onClick={() => {
        if (!picked) return leave();

        void confirm({
          message: t('leave-picked', 'Leave the {{count}} picked products without adding them?', {
            count: picked,
          }),
        }).then(leave);
      }}
    >
      <IconPlus />
      {t('new-product', 'New product')}
    </Button>
  );
};

/** The chooser's contents, fresh each time it opens. */
const Chooser = ({ dealId, adding, onAdd, onClose }: Adding & { onClose: () => void }) => {
  const { t } = useTranslation('sales');
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [picked, setPicked] = useState<LineProduct[]>([]);

  return (
    <>
      <Command.Input
        variant="primary"
        value={search}
        onValueChange={setSearch}
        placeholder={t('search-products', 'Search products')}
        focusOnMount
        trailing={
          <CategorySelect
            label={t('category', 'Category')}
            empty={t('any-category', 'Any category')}
            value={categoryId}
            onChange={setCategoryId}
            className="w-48 shrink-0"
          />
        }
      />
      <div className="grid h-96 grid-cols-1 grid-rows-2 sm:grid-cols-2 sm:grid-rows-1">
        <Found
          dealId={dealId}
          search={search}
          categoryId={categoryId}
          picked={picked}
          onPick={(product) => setPicked((all) => [...all, product])}
        />
        <Picked
          picked={picked}
          onRemove={(productId) =>
            setPicked((all) => all.filter((product) => product.id !== productId))
          }
        />
      </div>
      <div className="flex items-center gap-2 border-t p-3">
        <NewProduct picked={picked.length} onLeave={onClose} />
        <Button variant="secondary" className="ml-auto" onClick={onClose}>
          {t('cancel', 'Cancel')}
        </Button>
        <Button
          disabled={!picked.length || adding}
          onClick={() =>
            onAdd(
              picked.map((product) => product.id),
              onClose,
            )
          }
        >
          {t('add-products-count', 'Add {{count}} products', {
            defaultValue_one: 'Add {{count}} product',
            count: picked.length,
          })}
        </Button>
      </div>
    </>
  );
};

/**
 * Many products at once, as main's chooser: search and a category on the left, the picked on
 * the right, then one add. It lists only what the deal's pipeline sells.
 */
export const ProductChooser = ({
  open,
  onOpenChange,
  ...adding
}: Adding & { open: boolean; onOpenChange: (open: boolean) => void }) => {
  const { t } = useTranslation('sales');

  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('add-products', 'Add products')}
      shouldFilter={false}
      className="max-w-4xl"
    >
      <Chooser {...adding} onClose={() => onOpenChange(false)} />
    </Command.Dialog>
  );
};
