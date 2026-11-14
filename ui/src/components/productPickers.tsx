import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useProductCategories, useProductSearch, useProducts } from '../lib/people.ts';
import { MultiPicker, Picker } from './Picker.tsx';

type Common = { label: string; placeholder?: string; disabled?: boolean };

/** The picked products first, then those matching the search, each once. */
const useProductOptions = (picked: string[]) => {
  const [search, setSearch] = useState('');
  const known = useProducts(picked);
  const found = useProductSearch(search);
  const rows = [...picked.flatMap((id) => known.get(id) ?? []), ...(found.data?.data ?? [])];
  const options = [...new Map(rows.map((row) => [row.id, row])).values()].map((row) => ({
    value: row.id,
    label: row.code ? `${row.code} ${row.name}` : row.name,
  }));

  return { options, onSearch: setSearch, loading: found.isFetching };
};

/** Products of core's shared catalog. */
export const ProductsPicker = ({
  value,
  onChange,
  ...common
}: Common & { value: string[]; onChange: (ids: string[]) => void }) => {
  const { t } = useTranslation('sales');
  const options = useProductOptions(value);

  return (
    <MultiPicker
      variant="outline"
      className="w-full"
      placeholder={t('no-products', 'No products')}
      {...common}
      {...options}
      values={value}
      onChange={onChange}
    />
  );
};

/** One product of core's shared catalog. */
export const ProductSelect = ({
  value,
  onChange,
  ...common
}: Common & { value: string | null; onChange: (id: string | null) => void }) => {
  const { t } = useTranslation('sales');
  const options = useProductOptions(value ? [value] : []);

  return (
    <Picker
      variant="outline"
      className="w-full"
      placeholder={t('pick-product', 'Pick a product')}
      {...common}
      {...options}
      value={value}
      onChange={onChange}
    />
  );
};

/** Product categories, as core names them. */
export const CategoriesPicker = ({
  value,
  onChange,
  ...common
}: Common & { value: string[]; onChange: (ids: string[]) => void }) => {
  const { t } = useTranslation('sales');
  const categories = useProductCategories();

  return (
    <MultiPicker
      variant="outline"
      className="w-full"
      placeholder={t('no-categories', 'No categories')}
      {...common}
      loading={categories.isPending}
      options={(categories.data?.data ?? []).map((category) => ({
        value: category.id,
        label: category.name,
      }))}
      values={value}
      onChange={onChange}
    />
  );
};
