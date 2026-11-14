import { Input } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Field } from '../../components/Field.tsx';
import { MemberSelect, MembersPicker } from '../../components/pickers.tsx';
import { TeamSelect } from '../../components/teamPickers.tsx';
import type { TeamInput } from '../../lib/types.ts';

/** A team's name, code, parent, supervisor and members. */
export const TeamFields = ({
  draft,
  onChange,
}: {
  draft: TeamInput;
  onChange: (patch: Partial<TeamInput>) => void;
}) => {
  const { t } = useTranslation('sales');

  return (
    <>
      <Field id="team-name" label={t('name', 'Name')}>
        <Input
          id="team-name"
          value={draft.name}
          onChange={(event) => onChange({ name: event.target.value })}
        />
      </Field>
      <Field id="team-code" label={t('code', 'Code')}>
        <Input
          id="team-code"
          value={draft.code ?? ''}
          onChange={(event) => onChange({ code: event.target.value || null })}
        />
      </Field>
      <Field label={t('parent-team', 'Under')}>
        <TeamSelect
          kind={draft.kind}
          label={t('parent-team', 'Under')}
          empty={t('top-level', 'Top level')}
          variant="outline"
          className="w-full"
          value={draft.parentId}
          onChange={(parentId) => onChange({ parentId })}
        />
      </Field>
      <Field
        label={t('supervisor', 'Supervisor')}
        hint={t('supervisor-hint', 'Sees the deals of this team and the teams under it.')}
      >
        <MemberSelect
          label={t('supervisor', 'Supervisor')}
          variant="outline"
          className="w-full"
          value={draft.supervisorId ?? null}
          onChange={(supervisorId) => onChange({ supervisorId })}
        />
      </Field>
      <Field label={t('members', 'Members')}>
        <MembersPicker
          label={t('members', 'Members')}
          variant="outline"
          className="w-full"
          value={draft.memberIds ?? []}
          onChange={(memberIds) => onChange({ memberIds })}
        />
      </Field>
    </>
  );
};
