import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { MembersPicker } from '~/components/pickers.tsx';
import { FieldGrid, PlainField, SettingField } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import type { AudienceField, PlanDraft } from './draft.ts';
import { ContactsPicker, TagsPicker, ViewsPicker } from './fields.tsx';

type Kind = 'customer' | 'company';

/** One audience list, drawn by its picker. */
const AudienceList = ({
  name,
  label,
  kind,
  picker,
}: {
  name: AudienceField;
  label: string;
  kind: Kind | 'user';
  picker: 'ids' | 'tags' | 'views';
}) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlanDraft>();
  const empty = t('anyone', 'Anyone');

  return (
    <SettingField control={control} name={name}>
      {(field) => (
        <PlainField label={label}>
          {kind === 'user' && (
            <MembersPicker
              variant="outline"
              className="w-full"
              label={label}
              empty={empty}
              value={field.value}
              onChange={field.onChange}
            />
          )}
          {kind !== 'user' && picker === 'ids' && (
            <ContactsPicker
              kind={kind}
              label={label}
              empty={empty}
              value={field.value}
              onChange={field.onChange}
            />
          )}
          {kind !== 'user' && picker === 'tags' && (
            <TagsPicker
              type={kind}
              label={label}
              empty={t('none', 'None')}
              value={field.value}
              onChange={field.onChange}
            />
          )}
          {kind !== 'user' && picker === 'views' && (
            <ViewsPicker
              recordType={kind}
              label={label}
              empty={empty}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        </PlainField>
      )}
    </SettingField>
  );
};

const partyFields = <P extends string>(prefix: P) =>
  ({
    ids: `${prefix}Ids`,
    tags: `${prefix}TagIds`,
    exclude: `${prefix}ExcludeTagIds`,
    views: `${prefix}SegmentIds`,
  }) as const;

const PARTIES = {
  customer: partyFields('customer'),
  company: partyFields('company'),
  brokerCustomer: partyFields('brokerCustomer'),
  brokerCompany: partyFields('brokerCompany'),
} as const;

/** A buyer or broker of one kind: who by name, by tag, not by tag, and by shared view. */
const PartyFields = ({ kind, broker }: { kind: Kind; broker: boolean }) => {
  const { t } = useTranslation('sales');

  const fields: Record<'ids' | 'tags' | 'exclude' | 'views', AudienceField> =
    PARTIES[broker ? (kind === 'customer' ? 'brokerCustomer' : 'brokerCompany') : kind];

  const title = kind === 'customer' ? t('customers', 'Customers') : t('companies', 'Companies');

  return (
    <FieldGrid>
      <AudienceList name={fields.ids} kind={kind} picker="ids" label={title} />
      <AudienceList
        name={fields.views}
        kind={kind}
        picker="views"
        label={t('views-of', '{{what}} views', { what: title })}
      />
      <AudienceList
        name={fields.tags}
        kind={kind}
        picker="tags"
        label={t('with-tags', 'With tags')}
      />
      <AudienceList
        name={fields.exclude}
        kind={kind}
        picker="tags"
        label={t('without-tags', 'Without tags')}
      />
    </FieldGrid>
  );
};

/**
 * Who the plan is for: the buyer, and the broker who sells for them. A list left empty holds
 * for anyone; base prices hold for everyone, so they have none.
 */
export const BuyersSection = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlanDraft>();
  const priority = useWatch({ control, name: 'priority' });

  if (priority === 'posBase' || priority === 'pipelineBase') return null;

  return (
    <>
      <SettingsSection
        title={t('buyers', 'Buyers')}
        description={t('buyers-hint', 'Who the plan is for. Empty lists hold for anyone.')}
      >
        <PartyFields kind="customer" broker={false} />
        <PartyFields kind="company" broker={false} />
        <FieldGrid>
          <AudienceList
            name="userIds"
            kind="user"
            picker="ids"
            label={t('team-members', 'Team members')}
          />
        </FieldGrid>
      </SettingsSection>
      <SettingsSection
        title={t('brokers', 'Brokers')}
        description={t('brokers-hint', 'Who sells for the buyer. Empty lists hold for anyone.')}
      >
        <PartyFields kind="customer" broker />
        <PartyFields kind="company" broker />
        <FieldGrid>
          <AudienceList
            name="brokerUserIds"
            kind="user"
            picker="ids"
            label={t('team-members', 'Team members')}
          />
        </FieldGrid>
      </SettingsSection>
    </>
  );
};
