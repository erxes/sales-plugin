import { IconTrash } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { MultiPicker, Picker } from '~/components/Picker.tsx';
import {
  ChoiceSetting,
  FieldGrid,
  SettingField,
  SwitchSetting,
} from '~/components/SettingsFields.tsx';
import { PROBABILITIES } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { useCampaignOptions, useWalletOptions } from '../labels.ts';
import { BandsEditor } from './BandsEditor.tsx';
import type { RulesDraft } from './dealRuleDraft.ts';

const useProbabilityOptions = () => {
  const { t } = useTranslation('sales');

  return PROBABILITIES.map((value) => ({
    value,
    label: value === 'won' ? t('won', 'Won') : value === 'lost' ? t('lost', 'Lost') : `${value}%`,
  }));
};

/** Where a rule earns or gives back: stages of its pipeline, or stages of one probability. */
const PlaceField = ({
  index,
  which,
  stages,
}: {
  index: number;
  which: 'earn' | 'refund';
  stages: { value: string; label: string }[];
}) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<RulesDraft>();
  const probabilities = useProbabilityOptions();
  const specific = useWatch({ control, name: `rules.${index}.reach` }) === 'specific_stages';
  const label = which === 'earn' ? t('earns-in', 'Earns in') : t('gives-back-in', 'Gives back in');

  return specific ? (
    <SettingField control={control} name={`rules.${index}.${which}StageIds`} label={label}>
      {(field) => (
        <MultiPicker
          variant="outline"
          className="w-full"
          label={label}
          placeholder={t('pick-stages', 'Pick stages')}
          options={stages}
          values={field.value}
          onChange={field.onChange}
        />
      )}
    </SettingField>
  ) : (
    <SettingField
      control={control}
      name={`rules.${index}.${which}Probability`}
      label={label}
      description={t('probability-stages-hint', 'Every stage of this probability.')}
    >
      {(field) => (
        <Picker
          variant="outline"
          className="w-full"
          label={label}
          none={t('none', 'None')}
          options={probabilities}
          value={field.value}
          onChange={(value) =>
            field.onChange(probabilities.find((option) => option.value === value)?.value ?? null)
          }
        />
      )}
    </SettingField>
  );
};

/** The amount bands that pick the tier, in the rule's wallet. */
const BandsField = ({ index, currency }: { index: number; currency: string }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<RulesDraft>();
  const walletId = useWatch({ control, name: `rules.${index}.walletId` });

  return (
    <SettingField
      control={control}
      name={`rules.${index}.bands`}
      label={t('tier-bands', 'Tiers by amount')}
    >
      {(field) => (
        <BandsEditor
          walletId={walletId}
          currency={currency}
          value={field.value}
          onChange={field.onChange}
        />
      )}
    </SettingField>
  );
};

/** What the rule gives: a campaign's points, or a wallet's tier. */
const GivesField = ({ index }: { index: number }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<RulesDraft>();
  const gives = useWatch({ control, name: `rules.${index}.gives` });
  const campaigns = useCampaignOptions();
  const wallets = useWalletOptions();
  const points = gives === 'points';
  const label = points ? t('score-campaign', 'Score campaign') : t('wallet', 'Wallet');

  return (
    <SettingField
      control={control}
      name={points ? `rules.${index}.campaignId` : `rules.${index}.walletId`}
      label={label}
    >
      {(field) => (
        <Picker
          variant="outline"
          className="w-full"
          label={label}
          options={points ? campaigns : wallets}
          value={field.value}
          onChange={field.onChange}
        />
      )}
    </SettingField>
  );
};

/** Where the rule reaches: every board, one board's pipelines, or one pipeline's stages. */
const ReachFields = ({ index }: { index: number }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<RulesDraft>();

  const [reach, boardId] = useWatch({
    control,
    name: [`rules.${index}.reach`, `rules.${index}.boardId`],
  });

  const boards = useQuery(orpc.boards.list.queryOptions({ input: {} })).data ?? [];
  const board = boards.find((item) => item.id === boardId);

  return (
    <>
      <ChoiceSetting
        control={control}
        name={`rules.${index}.reach`}
        label={t('reaches', 'Reaches')}
        choices={{
          every_board: t('reach-every-board', 'Every board'),
          every_pipeline: t('reach-every-pipeline', 'Every pipeline of a board'),
          specific_stages: t('reach-specific-stages', 'Stages of a pipeline'),
        }}
      />
      {reach !== 'every_board' && (
        <SettingField control={control} name={`rules.${index}.boardId`} label={t('board', 'Board')}>
          {(field) => (
            <Picker
              variant="outline"
              className="w-full"
              label={t('board', 'Board')}
              options={boards.map((item) => ({ value: item.id, label: item.name }))}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        </SettingField>
      )}
      {reach === 'specific_stages' && (
        <SettingField
          control={control}
          name={`rules.${index}.pipelineId`}
          label={t('pipeline', 'Pipeline')}
        >
          {(field) => (
            <Picker
              variant="outline"
              className="w-full"
              label={t('pipeline', 'Pipeline')}
              options={(board?.pipelines ?? []).map((item) => ({
                value: item.id,
                label: item.name,
              }))}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        </SettingField>
      )}
    </>
  );
};

/** One rule: what it gives, where it reaches, and where it earns (and gives back). */
export const DealRuleEditor = ({
  index,
  currency,
  canChange,
  onRemove,
}: {
  index: number;
  currency: string;
  canChange: boolean;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<RulesDraft>();

  const [gives, reach, pipelineId] = useWatch({
    control,
    name: [`rules.${index}.gives`, `rules.${index}.reach`, `rules.${index}.pipelineId`],
  });

  const pipeline = useQuery({
    ...orpc.pipelines.get.queryOptions({ input: { id: pipelineId ?? '' } }),
    enabled: reach === 'specific_stages' && Boolean(pipelineId),
  });

  const stages = (pipeline.data?.stages ?? []).map((stage) => ({
    value: stage.id,
    label: stage.name,
  }));

  return (
    <div className="space-y-4 rounded-md border p-4">
      <div className="flex items-start gap-2">
        <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2">
          <GivesField index={index} />
          <ReachFields index={index} />
          <PlaceField index={index} which="earn" stages={stages} />
          {gives === 'points' && <PlaceField index={index} which="refund" stages={stages} />}
        </div>
        {canChange && (
          <Button
            variant="ghost"
            size="icon"
            className="mt-6"
            aria-label={t('remove-rule', 'Remove rule')}
            onClick={onRemove}
          >
            <IconTrash />
          </Button>
        )}
      </div>
      {gives === 'tier' && (
        <FieldGrid>
          <BandsField index={index} currency={currency} />
          <SwitchSetting
            control={control}
            name={`rules.${index}.onlyUpgrade`}
            label={t('only-upgrade', 'Only move tiers up')}
            description={t('only-upgrade-hint', 'A customer whose tier would go down keeps it.')}
          />
        </FieldGrid>
      )}
    </div>
  );
};
