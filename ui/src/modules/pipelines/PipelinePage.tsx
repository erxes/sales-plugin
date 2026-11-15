import { IconLayoutKanban, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Input, PageContainer, Spinner, useConfirm } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { FormRow, FormSection } from '~/components/FormSheet.tsx';
import { SettingsHeader } from '~/components/SettingsTable.tsx';
import { ErrorState, Loading } from '~/components/States.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { paths } from '~/layout/paths.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { PipelineDetail } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { LabelsEditor } from './LabelsEditor.tsx';
import { PipelineAccess } from './PipelineAccess.tsx';
import { draftOf, type PipelineDraft } from './pipelineDraft.ts';
import { StagesEditor } from './StagesEditor.tsx';

const General = ({
  draft,
  set,
}: {
  draft: PipelineDraft;
  set: (change: Partial<PipelineDraft>) => void;
}) => {
  const { t } = useTranslation('sales');

  return (
    <FormSection title={t('general', 'General')}>
      <FormRow id="pipeline-name" label={t('name', 'Name')} icon={FIELD_ICONS.name} required>
        <Input
          id="pipeline-name"
          required
          maxLength={200}
          value={draft.name}
          onChange={(event) => set({ name: event.target.value })}
        />
      </FormRow>
      <FormRow
        id="pipeline-number"
        label={t('number-format', 'Deal numbers')}
        icon={FIELD_ICONS.number}
        hint={t('number-format-hint', 'A prefix such as D-{year}-')}
      >
        <Input
          id="pipeline-number"
          maxLength={60}
          value={draft.numberFormat ?? ''}
          onChange={(event) => set({ numberFormat: event.target.value || null })}
        />
      </FormRow>
      <FormRow
        id="pipeline-number-size"
        label={t('number-size', 'Digits in the number')}
        icon={FIELD_ICONS.number}
      >
        <Input
          id="pipeline-number-size"
          type="number"
          min={0}
          max={12}
          value={draft.numberSize ?? 0}
          onChange={(event) => set({ numberSize: Number(event.target.value) })}
        />
      </FormRow>
    </FormSection>
  );
};

const Editor = ({ pipeline }: { pipeline: PipelineDetail }) => {
  const { t } = useTranslation('sales');
  const navigate = useNavigate();
  const { confirm } = useConfirm();
  const [draft, setDraft] = useState(() => draftOf(pipeline));

  const set = (change: Partial<PipelineDraft>) =>
    setDraft((current) => ({ ...current, ...change }));

  const keys = [orpc.pipelines.key(), orpc.boards.key(), orpc.stages.key()];
  const save = useMutation(orpc.pipelines.update.mutationOptions(useMutationHandlers(keys)));

  const remove = useMutation(
    orpc.pipelines.remove.mutationOptions(
      useMutationHandlers(keys, () => void navigate(paths.settingsBoards)),
    ),
  );

  const valid = draft.name.trim() && (draft.stages ?? []).every((stage) => stage.name.trim());

  return (
    <>
      <PipelineHeader name={pipeline.name}>
        <Button type="submit" form="pipeline-form" disabled={!valid || save.isPending}>
          {save.isPending && <Spinner size="sm" />}
          {t('save', 'Save')}
        </Button>
      </PipelineHeader>
      <div className="styled-scroll min-h-0 flex-1 overflow-y-auto">
        <form
          id="pipeline-form"
          className="mx-auto flex w-full max-w-2xl flex-col gap-4 p-6"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate(draft);
          }}
        >
          <General draft={draft} set={set} />
          <PipelineAccess draft={draft} set={set} />
          <StagesEditor stages={draft.stages ?? []} onChange={(stages) => set({ stages })} />
          <LabelsEditor pipelineId={pipeline.id} labels={pipeline.labels} />
          <FormSection title={t('danger-zone', 'Delete')}>
            <span>
              <Button
                type="button"
                variant="destructive"
                onClick={() =>
                  void confirm({
                    message: t('remove-pipeline-confirm', 'Delete {{name}}?', {
                      name: pipeline.name,
                    }),
                  }).then(() => remove.mutate({ id: pipeline.id }))
                }
              >
                <IconTrash />
                {t('delete-pipeline', 'Delete pipeline')}
              </Button>
            </span>
          </FormSection>
        </form>
      </div>
    </>
  );
};

/** Sales › Settings › Boards and pipelines › the pipeline, with Save at the end. */
const PipelineHeader = ({ name, children }: { name?: string; children?: ReactNode }) => {
  const { t } = useTranslation('sales');

  return (
    <SettingsHeader
      parent={{
        label: t('boards-pipelines', 'Boards and pipelines'),
        to: paths.settingsBoards,
        icon: IconLayoutKanban,
      }}
      title={name ?? t('pipeline', 'Pipeline')}
    >
      {children}
    </SettingsHeader>
  );
};

/** `/sales/settings/pipelines/:id`: one pipeline's settings, access, stages and labels. */
export const PipelinePage = () => {
  const { pipelineId = '' } = useParams();
  const pipeline = useQuery(orpc.pipelines.get.queryOptions({ input: { id: pipelineId } }));

  return (
    <PageContainer>
      {pipeline.data ? (
        <Editor key={pipeline.data.updatedAt.toString()} pipeline={pipeline.data} />
      ) : (
        <>
          <PipelineHeader />
          {pipeline.isPending && <Loading />}
          {pipeline.error && (
            <ErrorState error={pipeline.error} retry={() => void pipeline.refetch()} />
          )}
        </>
      )}
    </PageContainer>
  );
};
