import { IconPlus, IconTrash } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useFieldArray, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FieldGrid, PlainField, SettingField, TextSetting } from '~/components/SettingsFields.tsx';
import { TeamSelect } from '~/components/teamPickers.tsx';
import type { PlacesDraft } from './placesDraft.ts';

/** One slip's team: the lines placed in this branch and department. */
const GroupRow = ({ index, onRemove }: { index: number; onRemove: () => void }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlacesDraft>();
  const path = `print.groups.${index}` as const;

  return (
    <span className="flex items-start gap-2">
      <SettingField control={control} name={`${path}.branchId`} className="flex-1">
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
      <SettingField control={control} name={`${path}.departmentId`} className="flex-1">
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
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t('remove', 'Remove')}
        onClick={onRemove}
      >
        <IconTrash className="size-4" />
      </Button>
    </span>
  );
};

/** The slips the stage prints: their header and footer, and one slip per group. */
export const PrintFields = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlacesDraft>();
  const groups = useFieldArray({ control, name: 'print.groups' });

  return (
    <>
      <FieldGrid>
        <TextSetting
          control={control}
          name="print.headerText"
          multiline
          label={t('slip-header', 'Header')}
        />
        <TextSetting
          control={control}
          name="print.footerText"
          multiline
          label={t('slip-footer', 'Footer')}
        />
      </FieldGrid>
      <PlainField
        label={t('slip-groups', 'A slip for each')}
        description={t(
          'slip-groups-hint',
          'With none, a slip for each branch and department the lines went to.',
        )}
      >
        <span className="flex flex-col gap-2">
          {groups.fields.map((group, index) => (
            <GroupRow key={group.id} index={index} onRemove={() => groups.remove(index)} />
          ))}
          <span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => groups.append({ branchId: null, departmentId: null })}
            >
              <IconPlus className="size-4" />
              {t('add-slip-group', 'Add slip')}
            </Button>
          </span>
        </span>
      </PlainField>
    </>
  );
};
