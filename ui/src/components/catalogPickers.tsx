import { useState } from 'react';
import { useProductCategories, useProductSearch, useProducts } from '~/lib/people.ts';
import { MultiPicker, Picker } from './Picker.tsx';

type Common = {
  /** Names the control for screen readers. */
  label: string;
  /** What shows with nothing picked. */
  empty: string;
  disabled?: boolean;
  className?: string;
};

const productLabel = (product: { name: string; code: string | null }) =>
  product.code ? `${product.code} ${product.name}` : product.name;

/** The products a search finds, with the picked ones first. */
const useProductOptions = (picked: string[], search: string) => {
  const known = useProducts(picked);
  const found = useProductSearch(search);

  const rows = [
    ...picked.flatMap((id) => known.get(id) ?? []),
    ...(found.data?.data ?? []).filter((product) => !picked.includes(product.id)),
  ];

  return {
    loading: found.isFetching,
    options: rows.map((product) => ({ value: product.id, label: productLabel(product) })),
  };
};

/** Several products of core's shared catalog. */
export const ProductsPicker = ({
  value,
  onChange,
  empty,
  ...rest
}: Common & { value: string[]; onChange: (ids: string[]) => void }) => {
  const [search, setSearch] = useState('');
  const { options, loading } = useProductOptions(value, search);

  return (
    <MultiPicker
      {...rest}
      variant="outline"
      placeholder={empty}
      values={value}
      onChange={onChange}
      onSearch={setSearch}
      loading={loading}
      options={options}
    />
  );
};

/** One product of core's shared catalog, or none. */
export const ProductSelect = ({
  value,
  onChange,
  empty,
  ...rest
}: Common & { value: string | null | undefined; onChange: (id: string | null) => void }) => {
  const [search, setSearch] = useState('');
  const { options, loading } = useProductOptions(value ? [value] : [], search);

  return (
    <Picker
      {...rest}
      variant="outline"
      none={empty}
      value={value}
      onChange={onChange}
      onSearch={setSearch}
      loading={loading}
      options={options}
    />
  );
};

/** Core's product categories as picker options. */
const useCategoryOptions = () => {
  const categories = useProductCategories();

  return {
    loading: categories.isPending,
    options: (categories.data?.data ?? []).map((category) => ({
      value: category.id,
      label: category.name,
    })),
  };
};

/** Several categories of core's catalog; a category includes its subcategories. */
export const CategoriesPicker = ({
  value,
  onChange,
  empty,
  ...rest
}: Common & { value: string[]; onChange: (ids: string[]) => void }) => {
  const categories = useCategoryOptions();

  return (
    <MultiPicker
      {...rest}
      {...categories}
      variant="outline"
      placeholder={empty}
      values={value}
      onChange={onChange}
    />
  );
};

/** One category of core's catalog, or any; a category includes its subcategories. */
export const CategorySelect = ({
  value,
  onChange,
  empty,
  ...rest
}: Common & { value: string | null; onChange: (id: string | null) => void }) => {
  const categories = useCategoryOptions();

  return (
    <Picker
      {...rest}
      {...categories}
      variant="outline"
      none={empty}
      value={value}
      onChange={onChange}
    />
  );
};
