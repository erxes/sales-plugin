import { IconArrowDown, IconArrowUp, IconPlus, IconTrash } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { CategoriesPicker, ProductsPicker } from '~/components/catalogPickers.tsx';
import { FieldGrid, SettingField, TextSetting } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import type { PosValues } from './posDraft.ts';

type IdsKey = 'categoryIds' | 'excludedCategoryIds' | 'productIds' | 'excludedProductIds';

/** Which categories and products a menu group holds. */
const Pickers = ({ index }: { index: number }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PosValues>();
  const none = t('none', 'None');

  const pickers: [IdsKey, string, typeof CategoriesPicker][] = [
    ['categoryIds', t('categories', 'Categories'), CategoriesPicker],
    ['excludedCategoryIds', t('excluded-categories', 'Except categories'), CategoriesPicker],
    ['productIds', t('products', 'Products'), ProductsPicker],
    ['excludedProductIds', t('excluded-products', 'Except products'), ProductsPicker],
  ];

  return (
    <FieldGrid>
      {pickers.map(([key, label, Picker]) => (
        <SettingField
          key={key}
          control={control}
          name={`productGroups.${index}.${key}`}
          label={label}
        >
          {(field) => (
            <Picker
              className="w-full"
              label={label}
              empty={none}
              value={field.value ?? []}
              onChange={field.onChange}
            />
          )}
        </SettingField>
      ))}
    </FieldGrid>
  );
};

const GroupCard = ({
  index,
  name,
  first,
  last,
  onMove,
  onRemove,
}: {
  index: number;
  name: string;
  first: boolean;
  last: boolean;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PosValues>();

  return (
    <fieldset className="flex min-w-0 flex-col gap-4 rounded-md border p-4">
      <legend className="sr-only">{name}</legend>
      <div className="flex items-start gap-2">
        <TextSetting
          control={control}
          name={`productGroups.${index}.name`}
          hideLabel
          label={t('group-name', 'Group name')}
          className="flex-1"
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={first}
          aria-label={t('move-up', 'Move {{name}} up', { name })}
          onClick={() => onMove(-1)}
        >
          <IconArrowUp className="size-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={last}
          aria-label={t('move-down', 'Move {{name}} down', { name })}
          onClick={() => onMove(1)}
        >
          <IconArrowDown className="size-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t('remove-group', 'Remove {{name}}', { name })}
          onClick={onRemove}
        >
          <IconTrash className="size-4" />
        </Button>
      </div>
      <Pickers index={index} />
    </fieldset>
  );
};

/** The till's menu sections: core products picked by category and id, in order. */
export const ProductGroupsEditor = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PosValues>();
  const groups = useFieldArray({ control, name: 'productGroups' });
  // What the groups hold now: a group's legend and buttons are named after what was typed.
  const rows = useWatch({ control, name: 'productGroups' });

  return (
    <SettingsSection
      title={t('menu', 'Menu')}
      description={t(
        'pos-groups-hint',
        'Each group is a section of the till’s menu. A category includes its subcategories.',
      )}
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => groups.append({ name: '' })}
        >
          <IconPlus className="size-4" />
          {t('add-group', 'Add group')}
        </Button>
      }
    >
      {groups.fields.map((group, index) => (
        <GroupCard
          key={group.id}
          index={index}
          name={rows[index]?.name || t('group-n', 'Group {{n}}', { n: index + 1 })}
          first={index === 0}
          last={index === groups.fields.length - 1}
          onMove={(by) => groups.swap(index, index + by)}
          onRemove={() => groups.remove(index)}
        />
      ))}
    </SettingsSection>
  );
};
