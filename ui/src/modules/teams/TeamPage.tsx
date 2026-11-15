import { useMutation } from '@tanstack/react-query';
import { useForm, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import { MemberSelect, MembersPicker } from '~/components/pickers.tsx';
import { FieldGrid, SettingField, TextSetting } from '~/components/SettingsFields.tsx';
import { SettingsForm, SettingsPage, SettingsSection } from '~/components/SettingsPage.tsx';
import { EmptyState } from '~/components/States.tsx';
import { TeamSelect, useTeams } from '~/components/teamPickers.tsx';
import { paths } from '~/layout/paths.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checkWith } from '~/lib/formCheck.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { Team, TeamInput, TeamKind } from '~/lib/types.ts';
import { client, orpc } from '~/orpc.ts';
import { useTeamWords } from './TeamsPage.tsx';

type Values = Required<TeamInput>;

const valuesOf = (kind: TeamKind, team?: Team): Values => ({
  kind,
  name: team?.name ?? '',
  code: team?.code ?? null,
  parentId: team?.parentId ?? null,
  supervisorId: team?.supervisorId ?? null,
  memberIds: team?.memberIds ?? [],
});

const picker = { variant: 'outline' as const, className: 'w-full' };

/** Who leads the team and who is in it. */
const PeopleSection = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<Values>();

  return (
    <SettingsSection
      title={t('people', 'People')}
      description={t('team-people-hint', 'Who leads the team and who is in it.')}
    >
      <FieldGrid>
        <SettingField
          control={control}
          name="supervisorId"
          label={t('supervisor', 'Supervisor')}
          description={t('supervisor-hint', 'Sees the deals of this team and the teams under it.')}
        >
          {(field) => (
            <MemberSelect
              {...picker}
              label={t('supervisor', 'Supervisor')}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        </SettingField>
        <SettingField control={control} name="memberIds" label={t('members', 'Members')}>
          {(field) => (
            <MembersPicker
              {...picker}
              label={t('members', 'Members')}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        </SettingField>
      </FieldGrid>
    </SettingsSection>
  );
};

const Editor = ({ kind, team, canChange }: { kind: TeamKind; team?: Team; canChange: boolean }) => {
  const { t } = useTranslation('sales');
  const navigate = useNavigate();

  const form = useForm<Values>({
    defaultValues: valuesOf(kind, team),
    resolver: checkWith(
      z.object({ name: z.string().trim().min(1, t('name-needed', 'A name is needed')) }),
    ),
  });

  const save = useMutation({
    ...useMutationHandlers([orpc.teams.key()], () => void navigate(paths.settingsTeams(kind))),
    mutationFn: ({ kind: _kind, ...input }: Values) =>
      team
        ? client.teams.update({ id: team.id, ...input })
        : client.teams.create({ kind, ...input }),
  });

  return (
    <SettingsForm
      form={form}
      canChange={canChange}
      isNew={!team}
      saving={save.isPending}
      onSave={(values) => save.mutate(values)}
    >
      <SettingsSection
        title={t('general', 'General')}
        description={t('team-general-hint', 'Its name and code, and the team it sits under.')}
      >
        <FieldGrid>
          <TextSetting control={form.control} name="name" label={t('name', 'Name')} />
          <TextSetting control={form.control} name="code" blank="null" label={t('code', 'Code')} />
          <SettingField control={form.control} name="parentId" label={t('parent-team', 'Under')}>
            {(field) => (
              <TeamSelect
                {...picker}
                kind={kind}
                label={t('parent-team', 'Under')}
                empty={t('top-level', 'Top level')}
                value={field.value}
                onChange={field.onChange}
              />
            )}
          </SettingField>
        </FieldGrid>
      </SettingsSection>
      <PeopleSection />
    </SettingsForm>
  );
};

/** `/sales/settings/teams/:kind/:id` (`new` for a blank one): a department or branch. */
export const TeamPage = () => {
  const { t } = useTranslation('sales');
  const params = useParams();
  const kind: TeamKind = params.kind === 'branch' ? 'branch' : 'department';
  const id = params.id ?? 'new';
  const words = useTeamWords(kind);
  const canChange = useMe().can('team.manage');
  const teams = useTeams(kind);
  const team = teams.data?.find((each) => each.id === id);
  const icon = kind === 'department' ? FIELD_ICONS.department : FIELD_ICONS.branch;

  return (
    <SettingsPage
      parent={{ label: words.title, to: paths.settingsTeams(kind), icon }}
      title={team?.name ?? words.new}
      query={teams}
    >
      {id === 'new' || team ? (
        <Editor
          key={team?.updatedAt.toString() ?? 'new'}
          kind={kind}
          team={team}
          canChange={canChange}
        />
      ) : (
        <EmptyState icon={<FIELD_ICONS.department />} title={t('not-found', 'Not found')} />
      )}
    </SettingsPage>
  );
};
