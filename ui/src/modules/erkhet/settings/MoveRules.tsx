import { IconPlus, IconTrash } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useFieldArray, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FieldGrid, SettingField, TextSetting } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { TeamSelect } from '~/components/teamPickers.tsx';
import type { MoveRule } from '~/lib/types.ts';

type Draft = { moveRules: MoveRule[] };

const BLANK: MoveRule = {
  branchId: null,
  departmentId: null,
  account: '',
  location: '',
  moveAccount: '',
  moveLocation: '',
};

const RuleCard = ({ index, onRemove }: { index: number; onRemove: () => void }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<Draft>();
  const path = `moveRules.${index}` as const;
  const title = t('move-rule-n', 'Rule {{n}}', { n: index + 1 });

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
        <TextSetting
          control={control}
          name={`${path}.account`}
          label={t('erkhet-from-account', 'From account')}
        />
        <TextSetting
          control={control}
          name={`${path}.location`}
          label={t('erkhet-from-location', 'From location')}
        />
        <TextSetting
          control={control}
          name={`${path}.moveAccount`}
          label={t('erkhet-to-account', 'To account')}
        />
        <TextSetting
          control={control}
          name={`${path}.moveLocation`}
          label={t('erkhet-to-location', 'To location')}
        />
      </FieldGrid>
    </fieldset>
  );
};

/** Where a stock move takes each line from and to, by the line's branch and department. */
export const MoveRules = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<Draft>();
  const rules = useFieldArray({ control, name: 'moveRules' });

  return (
    <SettingsSection
      title={t('erkhet-move-rules', 'Stock moves')}
      description={t(
        'erkhet-move-rules-hint',
        'Each line moves by the rule for its branch and department, from one account and location to another.',
      )}
      action={
        <Button type="button" variant="outline" size="sm" onClick={() => rules.append(BLANK)}>
          <IconPlus className="size-4" />
          {t('add-move-rule', 'Add rule')}
        </Button>
      }
    >
      {rules.fields.map((rule, index) => (
        <RuleCard key={rule.id} index={index} onRemove={() => rules.remove(index)} />
      ))}
    </SettingsSection>
  );
};
