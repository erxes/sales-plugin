import { IconPlus, IconTrash } from '@tabler/icons-react';
import { Button, useItemKeys } from 'erxes-ui';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { CategoriesPicker, ProductsPicker } from '~/components/catalogPickers.tsx';
import { FieldGrid, PlainField, SettingField } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import type { PlanDraft } from './draft.ts';
import { TagsPicker, ViewsPicker } from '~/components/groupPickers.tsx';
import { ChoiceSetting } from './fields.tsx';
import { APPLY_TYPES, usePricingLabels } from './labels.ts';

type ListField =
  | 'productIds'
  | 'excludeProductIds'
  | 'categoryIds'
  | 'excludeCategoryIds'
  | 'tagIds'
  | 'excludeTagIds'
  | 'segmentIds';

/** One list of ids of the plan, drawn by `kind`'s picker. */
const IdsField = ({
  name,
  label,
  kind,
}: {
  name: ListField;
  label: string;
  kind: 'product' | 'category' | 'tag' | 'view';
}) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlanDraft>();
  const empty = t('none', 'None');

  return (
    <SettingField control={control} name={name}>
      {(field) => (
        <PlainField label={label}>
          {kind === 'product' && (
            <ProductsPicker
              label={label}
              empty={empty}
              className="w-full"
              value={field.value}
              onChange={field.onChange}
            />
          )}
          {kind === 'category' && (
            <CategoriesPicker
              label={label}
              empty={empty}
              className="w-full"
              value={field.value}
              onChange={field.onChange}
            />
          )}
          {kind === 'tag' && (
            <TagsPicker
              type="product"
              label={label}
              empty={empty}
              value={field.value}
              onChange={field.onChange}
            />
          )}
          {kind === 'view' && (
            <ViewsPicker
              recordType="product"
              label={label}
              empty={empty}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        </PlainField>
      )}
    </SettingField>
  );
};

/** The bundles, each added and removed here; a bundle has no id, so its row keeps a key. */
const Bundles = ({
  value,
  onChange,
}: {
  value: string[][];
  onChange: (bundles: string[][]) => void;
}) => {
  const { t } = useTranslation('sales');
  const keys = useItemKeys(value.length);

  return (
    <div className="flex flex-col gap-2">
      {value.map((bundle, index) => (
        <div key={keys.keyAt(index)} className="flex items-center gap-2">
          <ProductsPicker
            label={t('bundle-n', 'Bundle {{n}}', { n: index + 1 })}
            empty={t('no-products', 'No products')}
            className="min-w-0 flex-1"
            value={bundle}
            onChange={(ids) => onChange(value.map((each, at) => (at === index ? ids : each)))}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t('remove', 'Remove')}
            onClick={() => {
              keys.removed(index);
              onChange(value.filter((_, at) => at !== index));
            }}
          >
            <IconTrash />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="secondary"
        className="self-start"
        onClick={() => {
          keys.added();
          onChange([...value, []]);
        }}
      >
        <IconPlus />
        {t('add-bundle', 'Add bundle')}
      </Button>
    </div>
  );
};

/** Each bundle prices only when every product of it is bought. */
const BundlesField = () => {
  const { control } = useFormContext<PlanDraft>();

  return (
    <SettingField control={control} name="bundles">
      {(field) => <Bundles value={field.value} onChange={field.onChange} />}
    </SettingField>
  );
};

/** Which products the plan prices, by the way it picks them, less the ones left out. */
export const ProductsSection = () => {
  const { t } = useTranslation('sales');
  const labels = usePricingLabels();
  const { control } = useFormContext<PlanDraft>();
  const applyType = useWatch({ control, name: 'applyType' });
  const excludes = applyType === 'category' || applyType === 'tag' || applyType === 'segment';

  return (
    <SettingsSection
      title={t('products', 'Products')}
      description={t('pricing-products-hint', 'The products the plan prices.')}
    >
      <FieldGrid>
        <ChoiceSetting
          control={control}
          name="applyType"
          label={t('apply-to', 'Pick by')}
          values={APPLY_TYPES}
          labels={labels.applyType}
        />
      </FieldGrid>
      {applyType === 'bundle' ? (
        <BundlesField />
      ) : (
        <FieldGrid>
          {applyType === 'product' && (
            <IdsField name="productIds" kind="product" label={t('products', 'Products')} />
          )}
          {applyType === 'category' && (
            <IdsField name="categoryIds" kind="category" label={t('categories', 'Categories')} />
          )}
          {applyType === 'tag' && <IdsField name="tagIds" kind="tag" label={t('tags', 'Tags')} />}
          {applyType === 'segment' && (
            <IdsField name="segmentIds" kind="view" label={t('product-views', 'Product views')} />
          )}
          {applyType === 'category' && (
            <IdsField
              name="excludeCategoryIds"
              kind="category"
              label={t('exclude-categories', 'Except categories')}
            />
          )}
          {applyType === 'tag' && (
            <IdsField name="excludeTagIds" kind="tag" label={t('exclude-tags', 'Except tags')} />
          )}
          {excludes && (
            <IdsField
              name="excludeProductIds"
              kind="product"
              label={t('exclude-products', 'Except products')}
            />
          )}
        </FieldGrid>
      )}
    </SettingsSection>
  );
};
