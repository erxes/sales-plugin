import { useTranslation } from 'react-i18next';
import { CategoriesPicker, ProductsPicker } from './catalogPickers.tsx';
import { FormRow } from './FormSheet.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';

/** Which products a rule covers; a scope without `productIds` picks by category only. */
export type ProductScope = {
  productIds?: string[];
  categoryIds: string[];
  excludeCategoryIds: string[];
  excludeProductIds: string[];
};

/** The products and categories a rule covers, less the ones left out. */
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
    <div className="flex flex-col gap-1">
      {productIds && (
        <FormRow label={t('products', 'Products')} icon={FIELD_ICONS.product}>
          <ProductsPicker
            label={t('products', 'Products')}
            empty={noProducts}
            className="w-full"
            value={productIds}
            onChange={(ids) => onChange({ productIds: ids })}
          />
        </FormRow>
      )}
      <FormRow label={t('categories', 'Categories')} icon={FIELD_ICONS.category}>
        <CategoriesPicker
          label={t('categories', 'Categories')}
          // Without products, no category means every one.
          empty={productIds ? noCategories : t('all-categories', 'All categories')}
          className="w-full"
          value={value.categoryIds}
          onChange={(categoryIds) => onChange({ categoryIds })}
        />
      </FormRow>
      <FormRow label={t('exclude-products', 'Except products')} icon={FIELD_ICONS.product}>
        <ProductsPicker
          label={t('exclude-products', 'Except products')}
          empty={noProducts}
          className="w-full"
          value={value.excludeProductIds}
          onChange={(excludeProductIds) => onChange({ excludeProductIds })}
        />
      </FormRow>
      <FormRow label={t('exclude-categories', 'Except categories')} icon={FIELD_ICONS.category}>
        <CategoriesPicker
          label={t('exclude-categories', 'Except categories')}
          empty={noCategories}
          className="w-full"
          value={value.excludeCategoryIds}
          onChange={(excludeCategoryIds) => onChange({ excludeCategoryIds })}
        />
      </FormRow>
    </div>
  );
};
