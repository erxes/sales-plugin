import { orpc as core } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { useFormat } from 'erxes-ui';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Picker } from '~/components/Picker.tsx';
import { MembersPicker } from '~/components/pickers.tsx';
import { FieldGrid, SettingField } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { isOneOf } from '@/ebarimt/labels.ts';
import { OWNER_TYPES, useLoyaltyLabels } from '@/loyalty/labels.ts';
import { ContactsPicker } from '@/pricing/fields.tsx';
import type { AssignmentDraft } from './assignmentDraft.ts';
import { useReach } from './AssignmentSentence.tsx';
import { ASSIGNMENT_AUDIENCES, TEAM_REWARDS, useAssignmentLabels } from './labels.ts';

/**
 * Whose owners it reaches; a new type clears who was picked. Team members hold no points or tiers,
 * so they get a coupon code instead.
 */
const OwnerTypeSetting = () => {
  const { t } = useTranslation('sales');
  const { control, setValue, getValues } = useFormContext<AssignmentDraft>();
  const labels = useLoyaltyLabels();

  return (
    <SettingField control={control} name="ownerType" label={t('owner-type', 'Owner type')}>
      {(field) => (
        <Picker
          variant="outline"
          className="w-full"
          label={t('owner-type', 'Owner type')}
          options={OWNER_TYPES.map((value) => ({ value, label: labels.ownerType[value] }))}
          value={field.value}
          onChange={(next) => {
            if (!isOneOf(OWNER_TYPES, next) || next === field.value) return;

            field.onChange(next);
            setValue('segmentId', null);
            setValue('ownerIds', []);

            if (next !== 'user') return;

            // Team members come in no segment: they are picked.
            setValue('audience', 'owners');

            if (!TEAM_REWARDS.includes(getValues('reward'))) setValue('reward', 'coupon');
          }}
        />
      )}
    </SettingField>
  );
};

const AudienceKindSetting = () => {
  const { t } = useTranslation('sales');
  const { control, setValue } = useFormContext<AssignmentDraft>();
  const labels = useAssignmentLabels();
  const ownerType = useWatch({ control, name: 'ownerType' });
  const kinds = ownerType === 'user' ? (['owners'] as const) : ASSIGNMENT_AUDIENCES;

  return (
    <SettingField control={control} name="audience" label={t('who-gets-it', 'Who gets it')}>
      {(field) => (
        <Picker
          variant="outline"
          className="w-full"
          label={t('who-gets-it', 'Who gets it')}
          options={kinds.map((value) => ({ value, label: labels.audience[value] }))}
          value={field.value}
          onChange={(next) => {
            if (!isOneOf(ASSIGNMENT_AUDIENCES, next)) return;

            field.onChange(next);

            // Picked owners never change, so there is nothing to run daily for.
            if (next === 'owners') setValue('schedule', 'once');
          }}
        />
      )}
    </SettingField>
  );
};

/** One of core's shared lists of customers or companies: a run reads it as the organisation. */
const SegmentSetting = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<AssignmentDraft>();
  const ownerType = useWatch({ control, name: 'ownerType' });

  const views = useQuery(
    core.views.list.queryOptions({
      input: { recordType: ownerType === 'company' ? 'company' : 'customer' },
    }),
  );

  return (
    <SettingField
      control={control}
      name="segmentId"
      label={t('segment', 'Segment')}
      description={t('assignment-segment-hint', 'A shared list in Contacts, as it is on each run.')}
    >
      {(field) => (
        <Picker
          variant="outline"
          className="w-full"
          label={t('segment', 'Segment')}
          placeholder={t('pick-segment', 'Pick a segment')}
          loading={views.isPending}
          options={(views.data?.data ?? [])
            .filter((view) => view.shared || view.id === field.value)
            .map((view) => ({ value: view.id, label: view.name }))}
          value={field.value}
          onChange={field.onChange}
        />
      )}
    </SettingField>
  );
};

const OwnersSetting = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<AssignmentDraft>();
  const ownerType = useWatch({ control, name: 'ownerType' });
  const label = t('assignment-owners', 'Who');
  const empty = t('pick-owners', 'Pick who gets it');

  return (
    <SettingField control={control} name="ownerIds" label={label}>
      {(field) =>
        ownerType === 'user' ? (
          <MembersPicker
            variant="outline"
            className="w-full"
            label={label}
            empty={empty}
            value={field.value}
            onChange={field.onChange}
          />
        ) : (
          <ContactsPicker
            kind={ownerType}
            label={label}
            empty={empty}
            value={field.value}
            onChange={field.onChange}
          />
        )
      }
    </SettingField>
  );
};

/** How many the audience reaches now: the count a run starts from. */
const Reach = () => {
  const { t } = useTranslation('sales');
  const format = useFormat();
  const { control } = useFormContext<AssignmentDraft>();

  const [ownerType, audience, segmentId, ownerIds] = useWatch({
    control,
    name: ['ownerType', 'audience', 'segmentId', 'ownerIds'],
  });

  const reach = useReach({ ownerType, audience, segmentId, ownerIds });

  if (reach.error) return <p className="text-sm text-destructive">{reach.error.message}</p>;

  if (!reach.data) return null;

  return (
    <p className="text-sm text-muted-foreground">
      {t('assignment-reach', 'Reaches {{total}} now.', {
        total: `${format.number(reach.data.count)}${reach.data.capped ? '+' : ''}`,
      })}
    </p>
  );
};

/** Who gets it: the members of a segment as each run finds them, or picked owners. */
export const AudienceSection = ({ locked }: { locked: boolean }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<AssignmentDraft>();
  const audience = useWatch({ control, name: 'audience' });

  return (
    <SettingsSection
      title={t('audience', 'Audience')}
      description={t(
        'assignment-audience-hint',
        'Who gets it. Each owner gets it once, however often it runs.',
      )}
    >
      <FieldGrid>
        {/* Once it has reached owners, every owner gets the same: the type stays. */}
        <fieldset disabled={locked} className="contents">
          <OwnerTypeSetting />
        </fieldset>
        <AudienceKindSetting />
      </FieldGrid>
      {audience === 'segment' ? <SegmentSetting /> : <OwnersSetting />}
      <Reach />
    </SettingsSection>
  );
};
