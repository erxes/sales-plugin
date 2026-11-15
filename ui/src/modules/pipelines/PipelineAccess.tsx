import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { MembersPicker } from '~/components/pickers.tsx';
import { FieldGrid, SettingField, SwitchSetting } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { TeamsPicker } from '~/components/teamPickers.tsx';
import type { PipelineDraft } from './pipelineDraft.ts';

/** Who sees the pipeline, and whose deals they see in it. */
export const PipelineAccess = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PipelineDraft>();
  const isPrivate = useWatch({ control, name: 'visibility' }) === 'private';

  return (
    <SettingsSection
      title={t('access', 'Access')}
      description={t('access-hint', 'Who sees the pipeline, and whose deals they see in it.')}
    >
      <SwitchSetting
        control={control}
        name="visibility"
        label={t('private', 'Private')}
        description={t(
          'private-hint',
          'Only its members and the departments and branches below see it.',
        )}
        toggle={{
          isOn: (visibility) => visibility === 'private',
          valueOf: (on) => (on ? 'private' : 'public'),
        }}
      />
      <FieldGrid>
        {isPrivate && (
          <SettingField control={control} name="memberIds" label={t('members', 'Members')}>
            {(field) => (
              <MembersPicker
                variant="outline"
                className="w-full"
                label={t('members', 'Members')}
                value={field.value ?? []}
                onChange={field.onChange}
              />
            )}
          </SettingField>
        )}
        <SettingField
          control={control}
          name="departmentIds"
          label={t('departments', 'Departments')}
          description={t(
            'pipeline-departments-hint',
            'Their supervisors see their members’ deals.',
          )}
        >
          {(field) => (
            <TeamsPicker
              kind="department"
              variant="outline"
              className="w-full"
              value={field.value ?? []}
              onChange={field.onChange}
            />
          )}
        </SettingField>
        <SettingField control={control} name="branchIds" label={t('branches', 'Branches')}>
          {(field) => (
            <TeamsPicker
              kind="branch"
              variant="outline"
              className="w-full"
              value={field.value ?? []}
              onChange={field.onChange}
            />
          )}
        </SettingField>
      </FieldGrid>
      <SwitchSetting
        control={control}
        name="onlyOwnDeals"
        label={t('only-own-deals', 'Members see only their own deals')}
      />
      <SwitchSetting
        control={control}
        name="onlyTeamDeals"
        label={t('only-team-deals', 'Members see only their departments’ deals')}
      />
    </SettingsSection>
  );
};
