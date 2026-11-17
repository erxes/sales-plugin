import { IconPlus } from '@tabler/icons-react';
import { Button, Combobox, Command, Popover, useMoney } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useProductSearch } from '~/lib/people.ts';

/** Picks a product from core's shared catalog; `onPick` gets its id. */
export const ProductPicker = ({
  currency,
  onPick,
  disabled,
}: {
  currency: string;
  onPick: (productId: string) => void;
  disabled?: boolean;
}) => {
  const money = useMoney();
  const { t } = useTranslation('sales');
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const found = useProductSearch(search);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      {/* Muted, as core's "+ Add tags" under a record's fields. */}
      <Popover.Trigger
        disabled={disabled}
        render={<Button variant="ghost" size="xs" tone="muted" className="self-start" />}
      >
        <IconPlus />
        {t('add-product', 'Add product')}
      </Popover.Trigger>
      <Combobox.Content className="w-80" aria-label={t('add-product', 'Add product')}>
        <Command shouldFilter={false}>
          <Command.Input
            placeholder={t('search-products', 'Search products')}
            onValueChange={setSearch}
            focusOnMount
          />
          <Command.List>
            <Combobox.Empty loading={found.isFetching}>
              {t('no-matches', 'No matches')}
            </Combobox.Empty>
            {found.data?.data.map((product) => (
              <Command.Item
                key={product.id}
                value={product.id}
                onSelect={() => {
                  onPick(product.id);
                  setOpen(false);
                }}
              >
                <span className="min-w-0 flex-1 truncate">
                  {product.code && (
                    <span className="mr-1.5 text-muted-foreground">{product.code}</span>
                  )}
                  {product.name}
                </span>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {money(product.price, currency)}
                </span>
              </Command.Item>
            ))}
          </Command.List>
        </Command>
      </Combobox.Content>
    </Popover>
  );
};
