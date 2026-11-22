import { productSearchQueries } from '@erxes/core-contract/client';
import { useProductOptions } from 'erxes-ui';
import { useState } from 'react';
import { useProductCategories } from '~/lib/people.ts';
import { MultiPicker, Picker } from './Picker.tsx';

type Common = {
  /** Names the control for screen readers. */
  label: string;
  /** What shows with nothing picked. */
  empty: string;
  disabled?: boolean;
  className?: string;
};

/** Several products of core's shared catalog. */
export const ProductsPicker = ({
  value,
  onChange,
  empty,
  ...rest
}: Common & { value: string[]; onChange: (ids: string[]) => void }) => {
  const [search, setSearch] = useState('');
  const { options, loading } = useProductOptions(productSearchQueries, true, value, search);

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
  const picked = value ? [value] : [];
  const { options, loading } = useProductOptions(productSearchQueries, true, picked, search);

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
