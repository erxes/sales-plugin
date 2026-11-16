import { useMutation, useQuery } from '@tanstack/react-query';
import { useForm, useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import { FieldGrid, TextSetting } from '~/components/SettingsFields.tsx';
import { SettingsForm, SettingsSection } from '~/components/SettingsPage.tsx';
import { type StageChoice, StagePicker } from '~/components/StagePicker.tsx';
import { EmptyState } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checkWith } from '~/lib/formCheck.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { ErkhetStageConfig, ErkhetStageInput } from '~/lib/types.ts';
import { client, orpc } from '~/orpc.ts';
import { useErkhetLabels } from '@/erkhet/labels.ts';
import { ChoiceSetting, InheritedSwitch, PayFieldsSection, RulesSetting } from './ErkhetFields.tsx';
import { ErkhetPage } from './ErkhetHeader.tsx';
import { MoveRules } from './MoveRules.tsx';

type Values = StageChoice &
  Required<Omit<ErkhetStageInput, 'stageId' | 'userEmail' | 'responseField'>> & {
    userEmail: string;
    responseField: string;
  };

const valuesOf = (config?: ErkhetStageConfig): Values => ({
  pipelineId: config?.pipelineId ?? null,
  stageId: config?.stageId ?? '',
  kind: config?.kind ?? 'sale',
  title: config?.title ?? '',
  userEmail: config?.userEmail ?? '',
  defaultPay: config?.defaultPay ?? null,
  payFields: config?.payFields ?? {},
  dateKind: config?.dateKind ?? 'now',
  returnKind: config?.returnKind ?? 'note',
  hasVat: config?.hasVat ?? null,
  hasCityTax: config?.hasCityTax ?? null,
  ruleIds: config?.ruleIds ?? [],
  moveRules: config?.moveRules ?? [],
  responseField: config?.responseField ?? '',
});

const inputOf = ({ pipelineId: _pipeline, userEmail, responseField, ...rest }: Values) => ({
  ...rest,
  userEmail: userEmail.trim() || null,
  responseField: responseField.trim() || null,
});

const useSchema = () => {
  const { t } = useTranslation('sales');

  return z.object({
    title: z.string().trim().min(1, t('title-needed', 'A title is needed')),
    stageId: z.string().min(1, t('stage-needed', 'Pick a stage')),
    userEmail: z.union([z.email(t('email-needed', 'An email address')), z.literal('')]),
  });
};

const Basics = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<Values>();
  const labels = useErkhetLabels();
  const kind = useWatch({ control, name: 'kind' });

  return (
    <SettingsSection
      title={t('stage', 'Stage')}
      description={t('erkhet-stage-hint', 'A deal entering this stage is sent to Erkhet.')}
    >
      <FieldGrid>
        <TextSetting control={control} name="title" label={t('title', 'Title')} />
        <ChoiceSetting
          control={control}
          name="kind"
          label={t('on-entering', 'On entering the stage')}
          choices={labels.stageKind}
        />
      </FieldGrid>
      <StagePicker />
      <FieldGrid>
        {kind === 'return' ? (
          <ChoiceSetting
            control={control}
            name="returnKind"
            label={t('erkhet-return-kind', 'Return as')}
            choices={labels.returnKind}
          />
        ) : (
          <ChoiceSetting
            control={control}
            name="dateKind"
            label={t('erkhet-date-kind', 'Document date')}
            choices={labels.dateKind}
          />
        )}
        <TextSetting
          control={control}
          name="userEmail"
          label={t('erkhet-user-email', 'Accountant email')}
          placeholder={t('as-general', 'As in General')}
        />
        <TextSetting
          control={control}
          name="responseField"
          label={t('erkhet-response-field', 'Keep a refusal in property')}
          description={t(
            'erkhet-response-field-hint',
            "The deal property that gets Erkhet's answer when it refuses.",
          )}
        />
      </FieldGrid>
    </SettingsSection>
  );
};

/** A sale's taxes and payments; a move's rules; a return needs neither. */
const ByKind = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<Values>();
  const [kind, pipelineId] = useWatch({ control, name: ['kind', 'pipelineId'] });

  const pipeline = useQuery({
    ...orpc.pipelines.get.queryOptions({ input: { id: pipelineId ?? '' } }),
    enabled: Boolean(pipelineId),
  });

  if (kind === 'return') return null;

  if (kind === 'move') return <MoveRules />;

  return (
    <>
      <SettingsSection
        title={t('taxes', 'Taxes')}
        description={t('stage-overrides-hint', 'Left empty, a field keeps the General settings.')}
      >
        <FieldGrid>
          <InheritedSwitch control={control} name="hasVat" label={t('has-vat', 'VAT')} />
          <InheritedSwitch
            control={control}
            name="hasCityTax"
            label={t('has-city-tax', 'City tax')}
          />
        </FieldGrid>
        <RulesSetting />
      </SettingsSection>
      <PayFieldsSection types={pipeline.data?.paymentTypes ?? []} inheritDefault />
    </>
  );
};

const Editor = ({ config, canChange }: { config?: ErkhetStageConfig; canChange: boolean }) => {
  const navigate = useNavigate();

  const form = useForm<Values>({
    defaultValues: valuesOf(config),
    resolver: checkWith(useSchema()),
  });

  const save = useMutation({
    ...useMutationHandlers([orpc.erkhet.key()], () => void navigate(paths.settingsErkhetStages)),
    // One config per stage: moving it to another stage drops the old one.
    mutationFn: async (input: ErkhetStageInput) => {
      const saved = await client.erkhet.saveStageConfig(input);

      if (config && config.stageId !== input.stageId) {
        await client.erkhet.removeStageConfig({ id: config.id });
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
      <ByKind />
    </SettingsForm>
  );
};

/** `/sales/settings/erkhet/stages/:id` (`new` for a blank one): what entering a stage sends. */
export const ErkhetStagePage = () => {
  const { t } = useTranslation('sales');
  const { id = 'new' } = useParams();
  const canChange = useMe().can('erkhet.manage');
  const configs = useQuery(orpc.erkhet.stageConfigs.queryOptions());
  const config = configs.data?.find((each) => each.id === id);
  const found = id === 'new' || config;

  return (
    <ErkhetPage
      title={config?.title ?? t('new-stage-config', 'New stage')}
      icon={FIELD_ICONS.stage}
      query={configs}
    >
      {found ? (
        <Editor key={config?.updatedAt.toString() ?? 'new'} config={config} canChange={canChange} />
      ) : (
        <EmptyState icon={<FIELD_ICONS.stage />} title={t('not-found', 'Not found')} />
      )}
    </ErkhetPage>
  );
};
