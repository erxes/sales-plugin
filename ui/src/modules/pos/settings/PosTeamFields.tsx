import { Alert } from 'erxes-ui';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FieldGrid, SettingField } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { TeamSelect, TeamsPicker } from '~/components/teamPickers.tsx';
import type { PosValues } from './posDraft.ts';

/**
 * The branch and department the till sells for, one stock place in erxes, and the branches whose
 * stock it may sell. A POS `waiting` for its place keeps no stock in erxes until it names one.
 */
export const PosTeamFields = ({ waiting }: { waiting: boolean }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PosValues>();

  return (
    <SettingsSection
      title={t('pos-teams', 'Branch and department')}
      description={t('pos-teams-hint', 'Who the till sells for, and whose stock it may sell.')}
    >
      {waiting && (
        <Alert variant="warning">
          <Alert.Description>
            {t(
              'pos-needs-stock-place',
              'This POS keeps no stock in erxes until you pick its branch or department: other POSes keep theirs at one.',
            )}
          </Alert.Description>
        </Alert>
      )}
      <FieldGrid>
        <SettingField
          control={control}
          name="branchId"
          label={t('branch', 'Branch')}
          description={t(
            'pos-branch-hint',
            'Orders taken here belong to it, and erxes keeps the till’s stock at this branch and department. Leave both empty only when one place keeps all stock.',
          )}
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
