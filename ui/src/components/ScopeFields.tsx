import { useTranslation } from 'react-i18next';
import { CategoriesPicker, ProductsPicker } from './catalogPickers.tsx';
import { FieldGrid, PlainField } from './SettingsFields.tsx';

/** Which products a rule covers; a scope without `productIds` picks by category only. */
export type ProductScope = {
  productIds?: string[];
  categoryIds: string[];
  excludeCategoryIds: string[];
  excludeProductIds: string[];
};

/** The products and categories a rule covers, less the ones left out, as one field of a settings form. */
export const ScopeFields = ({
  value,
  onChange,
}: {
  value: ProductScope;
  onChange: (patch: Partial<ProductScope>) => void;
}) => {
  const { t } = useTranslation('sales');
  const noProducts = t('no-products', 'No products');
  const noCategories = t('no-categories', 'No categories');
  const { productIds } = value;

  return (
    <FieldGrid>
      {productIds && (
        <PlainField label={t('products', 'Products')}>
          <ProductsPicker
            label={t('products', 'Products')}
            empty={noProducts}
            className="w-full"
            value={productIds}
            onChange={(ids) => onChange({ productIds: ids })}
          />
        </PlainField>
      )}
      <PlainField label={t('categories', 'Categories')}>
        <CategoriesPicker
          label={t('categories', 'Categories')}
          // Without products, no category means every one.
          empty={productIds ? noCategories : t('all-categories', 'All categories')}
          className="w-full"
          value={value.categoryIds}
          onChange={(categoryIds) => onChange({ categoryIds })}
        />
      </PlainField>
      <PlainField label={t('exclude-products', 'Except products')}>
        <ProductsPicker
          label={t('exclude-products', 'Except products')}
          empty={noProducts}
          className="w-full"
          value={value.excludeProductIds}
          onChange={(excludeProductIds) => onChange({ excludeProductIds })}
        />
      </PlainField>
      <PlainField label={t('exclude-categories', 'Except categories')}>
        <CategoriesPicker
          label={t('exclude-categories', 'Except categories')}
          empty={noCategories}
          className="w-full"
          value={value.excludeCategoryIds}
          onChange={(excludeCategoryIds) => onChange({ excludeCategoryIds })}
        />
      </PlainField>
    </FieldGrid>
  );
};
