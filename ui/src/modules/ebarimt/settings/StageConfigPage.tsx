import { useMutation, useQuery } from '@tanstack/react-query';
import { Form, Select, Spinner } from 'erxes-ui';
import { useForm, useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import { FieldGrid, SettingField, TextSetting } from '~/components/SettingsFields.tsx';
import { SettingsForm, SettingsSection } from '~/components/SettingsPage.tsx';
import { type StageChoice, StagePicker } from '~/components/StagePicker.tsx';
import { EmptyState } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checkWith } from '~/lib/formCheck.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { Overrides, StageConfig, StageConfigInput } from '~/lib/types.ts';
import { client, orpc } from '~/orpc.ts';
import { EbarimtPage } from './EbarimtHeader.tsx';
import { PaymentCodes } from './PaymentCodes.tsx';
import { EbarimtConfigField, SendingFields } from './ReceiptFields.tsx';

/** The form: the stage and what entering it does, with the overrides beside them. */
type Values = StageChoice & Pick<StageConfigInput, 'kind' | 'title'> & Overrides;

const valuesOf = (config?: StageConfig): Values => ({
  ...config?.overrides,
  pipelineId: config?.pipelineId ?? null,
  stageId: config?.stageId ?? '',
  kind: config?.kind ?? 'put',
  title: config?.title ?? '',
});

const inputOf = ({ pipelineId: _pipeline, stageId, kind, title, ...overrides }: Values) => ({
  stageId,
  kind,
  title,
  overrides,
});

const useSchema = () => {
  const { t } = useTranslation('sales');

  return z.object({
    title: z.string().trim().min(1, t('title-needed', 'A title is needed')),
    stageId: z.string().min(1, t('stage-needed', 'Pick a stage')),
  });
};

const Basics = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<Values>();

  return (
    <SettingsSection
      title={t('stage', 'Stage')}
      description={t(
        'stage-config-hint',
        'A deal entering this stage gets a receipt or has its receipts returned.',
      )}
    >
      <FieldGrid>
        <TextSetting control={control} name="title" label={t('title', 'Title')} />
        <SettingField
          control={control}
          name="kind"
          label={t('on-entering', 'On entering the stage')}
          controlInside
        >
          {(field) => (
            <Select
              value={field.value}
              onValueChange={(next) => field.onChange(next === 'return' ? 'return' : 'put')}
            >
              <Form.Control>
                <Select.Trigger className="h-8">
                  <Select.Value />
                </Select.Trigger>
              </Form.Control>
              <Select.Content>
                <Select.Item value="put">{t('kind-put', 'Issue a receipt')}</Select.Item>
                <Select.Item value="return">{t('kind-return', 'Return the receipts')}</Select.Item>
              </Select.Content>
            </Select>
          )}
        </SettingField>
      </FieldGrid>
      <StagePicker />
    </SettingsSection>
  );
};

/**
 * Only a stage that issues receipts changes the settings: another of core's eBarimt configs than
 * its pipeline's, and sending; what it leaves keeps the pipeline's and the General settings.
 */
const Overriding = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<Values>();
  const [kind, pipelineId] = useWatch({ control, name: ['kind', 'pipelineId'] });
  const settings = useQuery(orpc.ebarimt.settings.queryOptions());

  if (kind !== 'put') return null;

  return (
    <>
      <SettingsSection
        title={t('stage-merchant', 'Merchant')}
        description={t(
          'stage-ebarimt-hint',
          'The eBarimt config this stage’s receipts go through, its merchant and taxes.',
        )}
      >
        <EbarimtConfigField<Values>
          name="ebarimtId"
          inherit={t('pipeline-ebarimt', 'The pipeline’s')}
        />
      </SettingsSection>
      <SettingsSection
        title={t('sending', 'Sending')}
        description={t('stage-sending-hint', 'Left as is, the General settings.')}
      >
        {/* The switches show the General settings until the stage sets its own: not before they load. */}
        {settings.isPending ? (
          <Spinner />
        ) : (
          <SendingFields inherited={settings.data ?? undefined} />
        )}
      </SettingsSection>
      {pipelineId && <PaymentCodes pipelineId={pipelineId} />}
    </>
  );
};

const StageConfigForm = ({ config, canChange }: { config?: StageConfig; canChange: boolean }) => {
  const navigate = useNavigate();

  const form = useForm<Values>({
    defaultValues: valuesOf(config),
    resolver: checkWith(useSchema()),
  });

  const save = useMutation({
    ...useMutationHandlers([orpc.ebarimt.key()], () => void navigate(paths.settingsEbarimtStages)),
    // One setting per stage: moving it to another stage drops the old one.
    mutationFn: async (input: StageConfigInput) => {
      const saved = await client.ebarimt.saveStageConfig(input);

      if (config && config.stageId !== input.stageId) {
        await client.ebarimt.removeStageConfig({ id: config.id });
      }

      return saved;
    },
  });

  return (
    <SettingsForm
      form={form}
      canChange={canChange}
      isNew={!config}
      saving={save.isPending}
      onSave={(values) => save.mutate(inputOf(values))}
    >
      <Basics />
      <Overriding />
    </SettingsForm>
  );
};

/** `/sales/settings/ebarimt/stages/:id` (`new` for a blank one): what entering a stage does. */
export const StageConfigPage = () => {
  const { t } = useTranslation('sales');
  const { id = 'new' } = useParams();
  const canChange = useMe().can('ebarimt.manage');
  const configs = useQuery(orpc.ebarimt.stageConfigs.queryOptions());
  const config = configs.data?.find((each) => each.id === id);
  const found = id === 'new' || config;

  return (
    <EbarimtPage
      title={config?.title ?? t('new-stage-config', 'New stage')}
      icon={FIELD_ICONS.stage}
      query={configs}
    >
      {found ? (
        <StageConfigForm
          key={config?.updatedAt.toString() ?? 'new'}
          config={config}
          canChange={canChange}
        />
      ) : (
        <EmptyState icon={<FIELD_ICONS.stage />} title={t('not-found', 'Not found')} />
      )}
    </EbarimtPage>
  );
};
