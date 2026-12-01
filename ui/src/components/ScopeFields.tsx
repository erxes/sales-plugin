import { useTranslation } from 'react-i18next';
import { CategoriesPicker, ProductsPicker } from './catalogPickers.tsx';
import { TagsPicker, ViewsPicker } from './groupPickers.tsx';
import { FieldGrid, PlainField } from './SettingsFields.tsx';

/** Which products a rule covers; a scope without `productIds` picks by category only. */
export type ProductScope = {
  productIds?: string[];
  categoryIds: string[];
  excludeCategoryIds: string[];
  excludeProductIds: string[];
};

/** What a scope with `tagIds` picks by too: core's product tags and shared product views. */
type Groups = { tagIds: string[]; viewIds: string[]; excludeTagIds: string[] };

type Props = {
  value: ProductScope & Partial<Groups>;
  onChange: (patch: Partial<ProductScope & Groups>) => void;
};

/** The products a rule takes by their tags and product views, and the tags it leaves out. */
const ByGroups = ({ value, onChange }: Props) => {
  const { t } = useTranslation('sales');
  const any = t('any', 'Any');

  return (
    <>
      <PlainField label={t('tags', 'Tags')}>
        <TagsPicker
          type="product"
          label={t('tags', 'Tags')}
          empty={any}
          value={value.tagIds ?? []}
          onChange={(tagIds) => onChange({ tagIds })}
        />
      </PlainField>
      <PlainField label={t('product-views', 'Product views')}>
        <ViewsPicker
          recordType="product"
          label={t('product-views', 'Product views')}
          empty={any}
          value={value.viewIds ?? []}
          onChange={(viewIds) => onChange({ viewIds })}
        />
      </PlainField>
    </>
  );
};

/** The products and categories a rule covers, less the ones left out, as one field of a settings form. */
export const ScopeFields = ({ value, onChange }: Props) => {
  const { t } = useTranslation('sales');
  const noProducts = t('no-products', 'No products');
  const noCategories = t('no-categories', 'No categories');
  const { productIds, tagIds } = value;
  const byGroups = tagIds !== undefined;

  return (
    <FieldGrid columns={byGroups ? 3 : 2}>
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
      {byGroups && <ByGroups value={value} onChange={onChange} />}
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
      {byGroups && (
        <PlainField label={t('exclude-tags', 'Except tags')}>
          <TagsPicker
            type="product"
            label={t('exclude-tags', 'Except tags')}
            empty={t('no-tags', 'No tags')}
            value={value.excludeTagIds ?? []}
            onChange={(excludeTagIds) => onChange({ excludeTagIds })}
          />
        </PlainField>
      )}
    </FieldGrid>
  );
};
