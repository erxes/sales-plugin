import { IconChevronLeft } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Button,
  Input,
  Label,
  PageContainer,
  PageHeader,
  Spinner,
  Switch,
  useConfirm,
} from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { MembersPicker } from '../components/pickers.tsx';
import { ErrorState, Loading } from '../components/States.tsx';
import { paths } from '../layout/paths.ts';
import { useMutationHandlers } from '../lib/mutations.ts';
import type { PipelineDetail } from '../lib/types.ts';
import { orpc } from '../orpc.ts';
import { LabelsEditor } from './LabelsEditor.tsx';
import { draftOf, type PipelineDraft } from './pipelineDraft.ts';
import { StagesEditor } from './StagesEditor.tsx';

const Field = ({
  id,
  label,
  children,
}: {
  id?: string;
  label: string;
  children: React.ReactNode;
}) => (
  <span className="flex flex-col gap-1.5">
    <Label htmlFor={id}>{label}</Label>
    {children}
  </span>
);

const General = ({
  draft,
  set,
}: {
  draft: PipelineDraft;
  set: (change: Partial<PipelineDraft>) => void;
}) => {
  const { t } = useTranslation('sales');
  const isPrivate = draft.visibility === 'private';

  return (
    <section className="grid gap-4 sm:grid-cols-2">
      <Field id="pipeline-name" label={t('name', 'Name')}>
        <Input
          id="pipeline-name"
          required
          maxLength={200}
          value={draft.name}
          onChange={(event) => set({ name: event.target.value })}
        />
      </Field>
      <Field label={t('private', 'Private')}>
        <span className="flex h-9 items-center gap-2">
          <Switch
            checked={isPrivate}
            aria-label={t('private', 'Private')}
            onCheckedChange={(checked) => set({ visibility: checked ? 'private' : 'public' })}
          />
          {isPrivate && (
            <MembersPicker
              variant="outline"
              label={t('members', 'Members')}
              value={draft.memberIds ?? []}
              onChange={(memberIds) => set({ memberIds })}
            />
          )}
        </span>
      </Field>
      <Field id="pipeline-number" label={t('number-format', 'Deal numbers, e.g. D-{year}-')}>
        <Input
          id="pipeline-number"
          maxLength={60}
          value={draft.numberFormat ?? ''}
          onChange={(event) => set({ numberFormat: event.target.value || null })}
        />
      </Field>
      <Field id="pipeline-number-size" label={t('number-size', 'Digits in the number')}>
        <Input
          id="pipeline-number-size"
          type="number"
          min={0}
          max={12}
          value={draft.numberSize ?? 0}
          onChange={(event) => set({ numberSize: Number(event.target.value) })}
        />
      </Field>
      <span className="flex items-center gap-2 text-sm">
        <Switch
          checked={draft.onlyOwnDeals ?? false}
          aria-label={t('only-own-deals', 'Members see only their own deals')}
          onCheckedChange={(onlyOwnDeals) => set({ onlyOwnDeals })}
        />
        {t('only-own-deals', 'Members see only their own deals')}
      </span>
    </section>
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
    <form
      className="flex max-w-3xl flex-col gap-8 p-6"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(draft);
      }}
    >
      <General draft={draft} set={set} />
      <StagesEditor stages={draft.stages ?? []} onChange={(stages) => set({ stages })} />
      <LabelsEditor pipelineId={pipeline.id} labels={pipeline.labels} />
      <span className="flex gap-2">
        <Button type="submit" disabled={!valid || save.isPending}>
          {save.isPending && <Spinner size="sm" />}
          {t('save', 'Save')}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="ml-auto text-destructive"
          onClick={() =>
            void confirm({
              message: t('remove-pipeline-confirm', 'Delete {{name}}?', { name: pipeline.name }),
            }).then(() => remove.mutate({ id: pipeline.id }))
          }
        >
          {t('delete-pipeline', 'Delete pipeline')}
        </Button>
      </span>
    </form>
  );
};

/** One pipeline's settings, stages and labels. */
export const PipelinePage = () => {
  const { t } = useTranslation('sales');
  const { pipelineId = '' } = useParams();
  const pipeline = useQuery(orpc.pipelines.get.queryOptions({ input: { id: pipelineId } }));

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start>
          <Link
            to={paths.settingsBoards}
            aria-label={t('back', 'Back')}
            className="text-muted-foreground"
          >
            <IconChevronLeft className="size-4" />
          </Link>
          <h1 className="text-sm font-semibold">
            {pipeline.data?.name ?? t('pipeline', 'Pipeline')}
          </h1>
        </PageHeader.Start>
      </PageHeader>
      <div className="styled-scroll min-h-0 flex-1 overflow-y-auto">
        {pipeline.isPending && <Loading />}
        {pipeline.error && (
          <ErrorState error={pipeline.error} retry={() => void pipeline.refetch()} />
        )}
        {pipeline.data && (
          <Editor key={pipeline.data.updatedAt.toString()} pipeline={pipeline.data} />
        )}
      </div>
    </PageContainer>
  );
};
