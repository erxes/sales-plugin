import { IconLayoutKanban, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, toast, useConfirm } from 'erxes-ui';
import { useForm, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import { FieldGrid, NumberSetting, TextSetting } from '~/components/SettingsFields.tsx';
import { type PaymentChoice, PaymentsCard } from '~/components/PaymentsCard.tsx';
import { PaymentTypesEditor } from '~/components/PaymentTypesEditor.tsx';
import { SettingsForm, SettingsPage, SettingsSection } from '~/components/SettingsPage.tsx';
import { paths } from '~/layout/paths.ts';
import { checkWith } from '~/lib/formCheck.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers, useRemoveHandlers } from '~/lib/mutations.ts';
import type { PipelineDetail } from '~/lib/types.ts';
import { client, orpc } from '~/orpc.ts';
import { usePointsRowRules } from '@/loyalty/ProgramPayments.tsx';
import { LabelsEditor } from './LabelsEditor.tsx';
import { PipelineAccess } from './PipelineAccess.tsx';
import { draftOf, type PipelineDraft } from './pipelineDraft.ts';
import { StagesEditor } from './StagesEditor.tsx';

const KEYS = [orpc.pipelines.key(), orpc.boards.key(), orpc.stages.key()];

const useSchema = () => {
  const { t } = useTranslation('sales');
  const pointsRow = usePointsRowRules();

  return z.object({
    name: z.string().trim().min(1, t('name-needed', 'A name is needed')),
    numberSize: z.int(t('whole-number', 'A whole number')).min(0).max(12),
    stages: z.array(z.object({ name: z.string().trim().min(1, t('needed', 'Needed')) })),
    paymentTypes: z.array(pointsRow),
  });
};

const General = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PipelineDraft>();

  return (
    <SettingsSection
      title={t('general', 'General')}
      description={t(
        'pipeline-general-hint',
        'The pipeline’s name and how its deals are numbered.',
      )}
    >
      <TextSetting control={control} name="name" label={t('name', 'Name')} />
      <FieldGrid>
        <TextSetting
          control={control}
          name="numberFormat"
          blank="null"
          placeholder="D-{year}-"
          label={t('number-prefix', 'Number prefix')}
          description={t(
            'number-prefix-hint',
            '{year}, {month} and {day} become the date. Left empty, deals get no number.',
          )}
        />
        <NumberSetting
          control={control}
          name="numberSize"
          blank="undefined"
          min={0}
          max={12}
          unit={t('digits-unit', 'digits')}
          label={t('number-size-short', 'Counter length')}
          description={t('number-size-hint', 'The counter after the prefix, padded with zeros.')}
        />
      </FieldGrid>
    </SettingsSection>
  );
};

const PipelineForm = ({ pipeline }: { pipeline: PipelineDetail }) => {
  const { t } = useTranslation('sales');

  const form = useForm<PipelineDraft>({
    defaultValues: draftOf(pipeline),
    resolver: checkWith(useSchema()),
  });

  const save = useMutation(
    orpc.pipelines.update.mutationOptions(
      useMutationHandlers(KEYS, () => toast({ title: t('pipeline-saved', 'Pipeline saved') })),
    ),
  );

  return (
    <SettingsForm
      form={form}
      canChange={useMe().can('pipeline.manage')}
      saving={save.isPending}
      onSave={(values) => save.mutate(values)}
    >
      <General />
      <PipelineAccess />
      <StagesEditor />
      <PaymentTypesEditor
        online
        description={t(
          'pipeline-payments-hint',
          'How the pipeline’s deals are paid. A type that pays with points takes them from the customer; an online one is paid by an invoice from core’s payment gateways.',
        )}
      />
    </SettingsForm>
  );
};

/** Deleting the pipeline and its deals' place in it. */
const DeleteSection = ({ pipeline }: { pipeline: PipelineDetail }) => {
  const { t } = useTranslation('sales');
  const navigate = useNavigate();
  const { confirm } = useConfirm();

  const remove = useMutation(
    orpc.pipelines.remove.mutationOptions(
      useRemoveHandlers(KEYS, () => void navigate(paths.settingsBoards)),
    ),
  );

  return (
    <SettingsSection
      title={t('delete-pipeline', 'Delete pipeline')}
      description={t(
        'delete-pipeline-hint',
        'Its stages go with it. A pipeline with deals stays: move or delete them first.',
      )}
    >
      <Button
        type="button"
        variant="destructive"
        disabled={remove.isPending}
        onClick={() =>
          void confirm({
            message: t('remove-pipeline-confirm', 'Delete {{name}}?', { name: pipeline.name }),
          }).then(() => remove.mutate({ id: pipeline.id }))
        }
      >
        <IconTrash />
        {t('delete-pipeline', 'Delete pipeline')}
      </Button>
    </SettingsSection>
  );
};

/**
 * `/sales/settings/pipelines/:id`: one pipeline's settings, access and stages
 * as one form; its payments card, labels and deleting it act at once, after the form.
 */
export const PipelinePage = () => {
  const { t } = useTranslation('sales');
  const { pipelineId = '' } = useParams();
  const canChange = useMe().can('pipeline.manage');
  const pipeline = useQuery(orpc.pipelines.get.queryOptions({ input: { id: pipelineId } }));
  const queryClient = useQueryClient();

  // The form starts again from a refetched pipeline (its `updatedAt`): the card's saves change
  // only their own fields here, so unsaved edits in the form stay.
  const savedPayments = ({ gatewayIds, ebarimtId }: PaymentChoice) => {
    queryClient.setQueryData(
      orpc.pipelines.get.queryKey({ input: { id: pipelineId } }),
      (old) => old && { ...old, paymentGatewayIds: gatewayIds, ebarimtId },
    );

    return queryClient.invalidateQueries({ queryKey: orpc.dealInvoices.key() });
  };

  return (
    <SettingsPage
      parent={{
        label: t('boards-pipelines', 'Boards and pipelines'),
        to: paths.settingsBoards,
        icon: IconLayoutKanban,
      }}
      title={pipeline.data?.name ?? t('pipeline', 'Pipeline')}
      query={pipeline}
    >
      {pipeline.data && (
        <>
          {/* A saved pipeline comes back with its new stages' ids: the form starts again from it. */}
          <PipelineForm key={pipeline.data.updatedAt.toString()} pipeline={pipeline.data} />
          {canChange && (
            <PaymentsCard
              saved={{
                gatewayIds: pipeline.data.paymentGatewayIds,
                ebarimtId: pipeline.data.ebarimtId,
              }}
              scope={`sales-payments:pipeline:${pipeline.data.id}`}
              canChange
              save={(choice) => client.pipelines.setPayments({ id: pipelineId, ...choice })}
              onSaved={(choice) => savedPayments(choice)}
            />
          )}
          {canChange && (
            <LabelsEditor pipelineId={pipeline.data.id} labels={pipeline.data.labels} />
          )}
          {canChange && <DeleteSection pipeline={pipeline.data} />}
        </>
      )}
    </SettingsPage>
  );
};
