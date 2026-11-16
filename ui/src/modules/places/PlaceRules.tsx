import { IconPlus, IconTrash } from '@tabler/icons-react';
import { Button, Form, Select } from 'erxes-ui';
import { useFieldArray, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ScopeFields } from '~/components/ScopeFields.tsx';
import { FieldGrid, NumberSetting, SettingField } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { TeamSelect } from '~/components/teamPickers.tsx';
import { blankPlace, type PlacesDraft } from './placesDraft.ts';

type Bound = 'moreThanQuantity' | 'lessThanQuantity' | 'moreThanPrice' | 'lessThanPrice';

/** The quantity, price and package size a line must have. */
const Limits = ({ index }: { index: number }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlacesDraft>();
  const path = `places.${index}` as const;

  const bounds: [Bound, string][] = [
    ['moreThanQuantity', t('quantity-above', 'Quantity above')],
    ['lessThanQuantity', t('quantity-below', 'Quantity below')],
    ['moreThanPrice', t('price-above', 'Unit price above')],
    ['lessThanPrice', t('price-below', 'Unit price below')],
  ];

  return (
    <FieldGrid>
      {bounds.map(([key, label]) => (
        <NumberSetting key={key} control={control} name={`${path}.${key}`} label={label} min={0} />
      ))}
      <SettingField
        control={control}
        name={`${path}.packages`}
        label={t('packages', 'Packages')}
        controlInside
      >
        {(field) => (
          <Select
            value={field.value ?? 'any'}
            onValueChange={(next) =>
              field.onChange(next === 'less' || next === 'at_least' ? next : null)
            }
          >
            <Form.Control>
              <Select.Trigger className="h-8">
                <Select.Value />
              </Select.Trigger>
            </Form.Control>
            <Select.Content>
              <Select.Item value="any">{t('packages-any', 'Any quantity')}</Select.Item>
              <Select.Item value="less">{t('packages-less', 'Less than a package')}</Select.Item>
              <Select.Item value="at_least">
                {t('packages-at-least', 'A package or more')}
              </Select.Item>
            </Select.Content>
          </Select>
        )}
      </SettingField>
    </FieldGrid>
  );
};

/** The branch and department a matching line goes to. */
const Place = ({ index }: { index: number }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlacesDraft>();
  const path = `places.${index}` as const;

  return (
    <FieldGrid>
      <SettingField control={control} name={`${path}.branchId`} label={t('branch', 'Branch')}>
        {(field) => (
          <TeamSelect
            kind="branch"
            variant="outline"
            className="w-full"
            value={field.value}
            onChange={field.onChange}
          />
        )}
      </SettingField>
      <SettingField
        control={control}
        name={`${path}.departmentId`}
        label={t('department', 'Department')}
      >
        {(field) => (
          <TeamSelect
            kind="department"
            variant="outline"
            className="w-full"
            value={field.value}
            onChange={field.onChange}
          />
        )}
      </SettingField>
    </FieldGrid>
  );
};

/** Where a matching line goes, and what it must match. */
const RuleCard = ({ index, onRemove }: { index: number; onRemove: () => void }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlacesDraft>();
  const title = t('place-rule-n', 'Rule {{n}}', { n: index + 1 });

  return (
    <fieldset className="flex min-w-0 flex-col gap-4 rounded-md border p-4">
      <legend className="sr-only">{title}</legend>
      <div className="flex items-center gap-2">
        <span className="flex-1 text-sm font-medium">{title}</span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t('remove', 'Remove')}
          onClick={onRemove}
        >
          <IconTrash className="size-4" />
        </Button>
      </div>
      <Place index={index} />
      <SettingField control={control} name={`places.${index}.scope`}>
        {(field) => (
          <ScopeFields
            value={field.value}
            onChange={(patch) => field.onChange({ ...field.value, ...patch })}
          />
        )}
      </SettingField>
      <Limits index={index} />
    </fieldset>
  );
};

/** The stage's place rules; the last rule a line matches decides its branch and department. */
export const PlaceRules = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlacesDraft>();
  const rules = useFieldArray({ control, name: 'places' });

  return (
    <SettingsSection
      title={t('place-rules', 'Places')}
      description={t(
        'place-rules-hint',
        'Each line gets the branch and department of the last rule it matches. A rule needs a branch or a department.',
      )}
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => rules.append(blankPlace())}
        >
          <IconPlus className="size-4" />
          {t('add-place-rule', 'Add rule')}
        </Button>
      }
    >
      {rules.fields.map((rule, index) => (
        <RuleCard key={rule.id} index={index} onRemove={() => rules.remove(index)} />
      ))}
    </SettingsSection>
  );
};
