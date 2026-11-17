import { IconPlus, IconTrash } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { TextSetting } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import type { PosValues } from './posDraft.ts';

/** The tables or seats orders are taken for, each with a unique code. */
export const SlotsEditor = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PosValues>();
  const slots = useFieldArray({ control, name: 'slots' });
  // What the rows hold now: a row's remove button is named after what was typed in it.
  const rows = useWatch({ control, name: 'slots' });

  return (
    <SettingsSection
      title={t('tables', 'Tables')}
      description={t(
        'slots-hint',
        'Tables or seats the till takes orders for. Each code is unique.',
      )}
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => slots.append({ code: '' })}
        >
          <IconPlus className="size-4" />
          {t('add-slot', 'Add table')}
        </Button>
      }
    >
      {slots.fields.map((slot, index) => (
        <div key={slot.id} className="flex items-start gap-2">
          <TextSetting
            control={control}
            name={`slots.${index}.code`}
            hideLabel
            label={t('slot-code', 'Table code')}
            placeholder={t('slot-code-example', 'Code, e.g. T1')}
            className="w-32"
          />
          <TextSetting
            control={control}
            name={`slots.${index}.name`}
            blank="null"
            hideLabel
            label={t('slot-name', 'Table name')}
            placeholder={t('slot-name-example', 'Name, e.g. Window')}
            className="flex-1"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t('remove-slot', 'Remove {{name}}', {
              name: rows[index]?.code || t('slot-n', 'Table {{n}}', { n: index + 1 }),
            })}
            onClick={() => slots.remove(index)}
          >
            <IconTrash className="size-4" />
          </Button>
        </div>
      ))}
    </SettingsSection>
  );
};
