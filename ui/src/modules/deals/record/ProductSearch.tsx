import { Combobox, Command, useMoney } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { LineProduct } from '~/lib/types.ts';
import { useLineProductSearch } from './lineProducts.ts';

/**
 * A product as the pickers list it: its code, its name, then the price a line takes here, with
 * core's struck through when a base price plan changed it.
 */
export const ProductName = ({ product }: { product: LineProduct }) => {
  const money = useMoney();

  return (
    <>
      <span className="min-w-0 flex-1 truncate">
        {product.code && <span className="mr-1.5 text-muted-foreground">{product.code}</span>}
        {product.name}
      </span>
      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
        {product.listPrice !== null && (
          <span className="mr-1 line-through">{money(product.listPrice, product.currency)}</span>
        )}
        {money(product.price, product.currency)}
      </span>
    </>
  );
};

/**
 * The products the deal's lines can take, searched by name or code; `onPick` gets the one
 * picked. It goes inside a popover's content.
 */
export const ProductSearch = ({
  dealId,
  onPick,
}: {
  dealId: string;
  onPick: (productId: string) => void;
}) => {
  const { t } = useTranslation('sales');
  const [search, setSearch] = useState('');
  const found = useLineProductSearch(dealId, search);

  return (
    <Command shouldFilter={false}>
      <Command.Input
        placeholder={t('search-products', 'Search products')}
        onValueChange={setSearch}
        focusOnMount
      />
      <Command.List>
        <Combobox.Empty loading={found.isFetching}>{t('no-matches', 'No matches')}</Combobox.Empty>
        {found.data?.items.map((product) => (
          <Command.Item key={product.id} value={product.id} onSelect={() => onPick(product.id)}>
            <ProductName product={product} />
          </Command.Item>
        ))}
      </Command.List>
    </Command>
  );
};
