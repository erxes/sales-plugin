import { useMutation } from '@tanstack/react-query';
import { Button, Dialog, Spinner } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutationHandlers } from '../../lib/mutations.ts';
import type { Team, TeamInput, TeamKind } from '../../lib/types.ts';
import { client, orpc } from '../../orpc.ts';
import { TeamFields } from './TeamFields.tsx';

const useTitle = (kind: TeamKind, editing: boolean) => {
  const { t } = useTranslation('sales');

  if (kind === 'department') {
    return editing
      ? t('edit-department', 'Edit department')
      : t('new-department', 'New department');
  }

  return editing ? t('edit-branch', 'Edit branch') : t('new-branch', 'New branch');
};

/** Adds or changes a department or branch: where it sits, who leads it and who is in it. */
export const TeamDialog = ({
  kind,
  team,
  onClose,
}: {
  kind: TeamKind;
  team?: Team;
  onClose: () => void;
}) => {
  const { t } = useTranslation('sales');

  const [draft, setDraft] = useState<TeamInput>(() => ({
    kind,
    name: team?.name ?? '',
    code: team?.code ?? null,
    parentId: team?.parentId ?? null,
    supervisorId: team?.supervisorId ?? null,
    memberIds: team?.memberIds ?? [],
  }));

  const save = useMutation({
    ...useMutationHandlers([orpc.teams.key()], onClose),
    mutationFn: (input: TeamInput) =>
      team
        ? client.teams.update({
            id: team.id,
            name: input.name,
            code: input.code,
            parentId: input.parentId,
            supervisorId: input.supervisorId,
            memberIds: input.memberIds,
          })
        : client.teams.create(input),
  });

  const title = useTitle(kind, Boolean(team));
  const valid = draft.name.trim().length > 0;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Content className="max-w-lg">
        <Dialog.Header>
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Description className="sr-only">{title}</Dialog.Description>
        </Dialog.Header>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();

            if (valid) save.mutate(draft);
          }}
        >
          <TeamFields
            draft={draft}
            onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
          />
          <Dialog.Footer>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('cancel', 'Cancel')}
            </Button>
            <Button type="submit" disabled={save.isPending || !valid}>
              {save.isPending && <Spinner size="sm" />}
              {t('save', 'Save')}
            </Button>
          </Dialog.Footer>
        </form>
      </Dialog.Content>
    </Dialog>
  );
};
