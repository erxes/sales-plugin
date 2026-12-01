import { IconPlus, IconTrash } from '@tabler/icons-react';
import { Button, DropdownMenu } from 'erxes-ui';
import { useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { MembersPicker } from '~/components/pickers.tsx';
import { PlainField, SettingField } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { AUDIENCE, type AudienceField, type AudienceList, type Party } from './audience.ts';
import type { PlanDraft } from './draft.ts';
import { TagsPicker, ViewsPicker } from '~/components/groupPickers.tsx';
import { ContactsPicker } from './fields.tsx';

/** What a list asks of the buyer or broker, in words. */
const useListLabel = () => {
  const { t } = useTranslation('sales');

  const kinds = {
    customer: {
      ids: t('who-customers', 'Customers'),
      views: t('who-customers-in-views', 'Customers in views'),
      tags: t('who-customers-tagged', 'Customers with tags'),
      exclude: t('who-customers-not-tagged', 'Not customers with tags'),
    },
    company: {
      ids: t('who-companies', 'Companies'),
      views: t('who-companies-in-views', 'Companies in views'),
      tags: t('who-companies-tagged', 'Companies with tags'),
      exclude: t('who-companies-not-tagged', 'Not companies with tags'),
    },
    user: {
      ids: t('team-members', 'Team members'),
      views: '',
      tags: '',
      exclude: '',
    },
  };

  return (list: AudienceList) => kinds[list.kind][list.how];
};

/** The list's picker: contacts or members by name, shared views, or tags. */
const ListPicker = ({
  list,
  label,
  value,
  onChange,
}: {
  list: AudienceList;
  label: string;
  value: string[];
  onChange: (ids: string[]) => void;
}) => {
  const { t } = useTranslation('sales');
  const props = { label, value, onChange, empty: t('pick', 'Pick…') };

  if (list.kind === 'user') {
    return <MembersPicker variant="outline" className="w-full" {...props} />;
  }

  switch (list.how) {
    case 'ids':
      return <ContactsPicker kind={list.kind} {...props} />;
    case 'views':
      return <ViewsPicker recordType={list.kind} {...props} />;
    case 'tags':
    case 'exclude':
      return <TagsPicker type={list.kind} {...props} />;
  }
};

/** One condition: what it asks, its picker, and the button that takes it off. */
const Condition = ({ list, onRemove }: { list: AudienceList; onRemove: () => void }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlanDraft>();
  const label = useListLabel()(list);

  return (
    <div className="flex items-end gap-2">
      <SettingField control={control} name={list.field} className="min-w-0 flex-1">
        {(field) => (
          <PlainField label={label}>
            <ListPicker list={list} label={label} value={field.value} onChange={field.onChange} />
          </PlainField>
        )}
      </SettingField>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t('remove-condition', 'Remove {{what}}', { what: label })}
        onClick={onRemove}
      >
        <IconTrash />
      </Button>
    </div>
  );
};

/** A buyer's or broker's conditions: the lists that name someone, and a menu to add one. */
const PartyConditions = ({ party, title }: { party: Party; title: string }) => {
  const { t } = useTranslation('sales');
  const { control, getValues, setValue } = useFormContext<PlanDraft>();
  const [added, setAdded] = useState<AudienceField[]>([]);
  const labelOf = useListLabel();

  useWatch({ control });

  const lists = AUDIENCE.filter((list) => list.party === party);

  const shown = lists.filter(
    (list) => getValues(list.field).length > 0 || added.includes(list.field),
  );

  const free = lists.filter((list) => !shown.includes(list));

  const remove = (field: AudienceField) => {
    setValue(field, [], { shouldDirty: true });
    setAdded(added.filter((each) => each !== field));
  };

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">{title}</h3>
      {shown.length === 0 && (
        <p className="text-sm text-muted-foreground">{t('who-anyone', 'Anyone')}</p>
      )}
      {shown.map((list) => (
        <Condition key={list.field} list={list} onRemove={() => remove(list.field)} />
      ))}
      {free.length > 0 && (
        <DropdownMenu>
          <DropdownMenu.Trigger
            render={<Button type="button" variant="secondary" className="self-start" />}
          >
            <IconPlus />
            {t('add-condition', 'Add condition')}
          </DropdownMenu.Trigger>
          <DropdownMenu.Content align="start">
            {free.map((list) => (
              <DropdownMenu.Item key={list.field} onClick={() => setAdded([...added, list.field])}>
                {labelOf(list)}
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu>
      )}
    </div>
  );
};

/**
 * Who the plan is for: conditions on the buyer, and on the broker who sells for them. A base
 * price holds for everyone, so it has none.
 */
export const AudienceSection = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlanDraft>();
  const priority = useWatch({ control, name: 'priority' });
  const base = priority === 'posBase' || priority === 'pipelineBase';

  return (
    <SettingsSection
      title={t('who', 'Who')}
      description={t(
        'who-hint',
        'A buyer holds when it is one of those named for its kind: by name, view or tag. A "not with tags" condition refuses. No conditions: anyone.',
      )}
    >
      {base ? (
        <p className="text-sm text-muted-foreground">
          {t('who-base', 'A base price holds for everyone.')}
        </p>
      ) : (
        <>
          <PartyConditions party="buyer" title={t('buyer', 'Buyer')} />
          <PartyConditions party="broker" title={t('broker', 'Broker')} />
        </>
      )}
    </SettingsSection>
  );
};
