import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FieldGrid, SettingField } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { TeamSelect, TeamsPicker } from '~/components/teamPickers.tsx';
import type { PosValues } from './posDraft.ts';

/** The branch and department the till sells for, and the branches whose stock it may sell. */
export const PosTeamFields = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PosValues>();

  return (
    <SettingsSection
      title={t('pos-teams', 'Branch and department')}
      description={t('pos-teams-hint', 'Who the till sells for, and whose stock it may sell.')}
    >
      <FieldGrid>
        <SettingField
          control={control}
          name="branchId"
          label={t('branch', 'Branch')}
          description={t('pos-branch-hint', 'Orders taken here belong to it.')}
        >
          {(field) => (
            <TeamSelect
              kind="branch"
              variant="outline"
              className="w-full"
              value={field.value ?? null}
              onChange={field.onChange}
            />
          )}
        </SettingField>
        <SettingField control={control} name="departmentId" label={t('department', 'Department')}>
          {(field) => (
            <TeamSelect
              kind="department"
              variant="outline"
              className="w-full"
              value={field.value ?? null}
              onChange={field.onChange}
            />
          )}
        </SettingField>
        <SettingField
          control={control}
          name="allowBranchIds"
          label={t('pos-allow-branches', 'May sell stock of')}
        >
          {(field) => (
            <TeamsPicker
              kind="branch"
              variant="outline"
              className="w-full"
              label={t('pos-allow-branches', 'May sell stock of')}
              empty={t('own-branch-only', 'Its own branch only')}
              value={field.value ?? []}
              onChange={field.onChange}
            />
          )}
        </SettingField>
      </FieldGrid>
    </SettingsSection>
  );
};
