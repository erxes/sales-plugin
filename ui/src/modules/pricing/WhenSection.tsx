import { IconPlus, IconTrash } from '@tabler/icons-react';
import { Badge, Button, toIsoDay } from 'erxes-ui';
import { useFieldArray, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { DateField } from '~/components/pickers.tsx';
import { FieldGrid, PlainField, SettingField } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import type { PlanDraft } from './draft.ts';
import { ChoiceSetting } from './fields.tsx';
import { SCHEDULE_MOMENTS, usePricingLabels } from './labels.ts';
import { WindowEditor } from './WindowEditor.tsx';

/** The days the plan holds between; either left empty is open-ended. */
const Dates = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlanDraft>();

  return (
    <FieldGrid>
      {(['startDate', 'endDate'] as const).map((name) => (
        <SettingField
          key={name}
          control={control}
          name={name}
          label={name === 'startDate' ? t('start-date', 'Start date') : t('end-date', 'End date')}
          controlInside
        >
          {(field) => (
            <DateField
              variant="outline"
              className="w-full"
              label={name}
              placeholder={
                name === 'startDate' ? t('no-start', 'From any day') : t('no-end', 'For good')
              }
              value={field.value}
              onChange={field.onChange}
            />
          )}
        </SettingField>
      ))}
    </FieldGrid>
  );
};

/** Days no window starts on, added with a calendar and taken off with ✕. */
const ClosedDates = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlanDraft>();

  return (
    <SettingField control={control} name="closedDates">
      {(field) => (
        <PlainField label={t('closed-dates', 'Closed dates')}>
          <div className="flex flex-wrap items-center gap-1">
            {field.value.map((date) => (
              <Badge
                key={date}
                variant="secondary"
                onClose={() => field.onChange(field.value.filter((each) => each !== date))}
              >
                {date}
              </Badge>
            ))}
            <DateField
              variant="outline"
              label={t('add-closed-date', 'Add closed date')}
              placeholder={t('add-closed-date', 'Add closed date')}
              value={null}
              onChange={(date) =>
                date && field.onChange([...new Set([...field.value, toIsoDay(date)])].toSorted())
              }
            />
          </div>
        </PlainField>
      )}
    </SettingField>
  );
};

/** The times the plan holds, each a window on the organisation's clock, and how they read. */
const Times = () => {
  const { t } = useTranslation('sales');
  const labels = usePricingLabels();
  const { control } = useFormContext<PlanDraft>();
  const { fields, append, remove } = useFieldArray({ control, name: 'activeWindows' });

  return (
    <div className="flex flex-col gap-3 border-t pt-4">
      <div>
        <h3 className="text-sm font-medium">{t('set-times', 'At set times')}</h3>
        <p className="text-xs text-muted-foreground">
          {t(
            'set-times-hint',
            "Only inside one of these, on the organisation's clock. None: all day.",
          )}
        </p>
      </div>
      {fields.map((field, index) => (
        <div key={field.id} className="flex items-start gap-2 rounded-md border p-3">
          <SettingField
            control={control}
            name={`activeWindows.${index}`}
            className="min-w-0 flex-1"
          >
            {(window) => <WindowEditor value={window.value} onChange={window.onChange} />}
          </SettingField>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t('remove', 'Remove')}
            onClick={() => remove(index)}
          >
            <IconTrash />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="secondary"
        className="self-start"
        onClick={() => append({ type: 'daily', startTime: '09:00', endTime: '18:00' })}
      >
        <IconPlus />
        {t('add-window', 'Add time')}
      </Button>
      {fields.length > 0 && (
        <>
          <FieldGrid>
            <ChoiceSetting
              control={control}
              name="scheduleMoment"
              label={t('schedule-moment', 'Read the time')}
              values={SCHEDULE_MOMENTS}
              labels={labels.moment}
            />
          </FieldGrid>
          <ClosedDates />
        </>
      )}
    </div>
  );
};

/** When the plan holds: between its dates, and at its set times if it has any. */
export const WhenSection = () => {
  const { t } = useTranslation('sales');

  return (
    <SettingsSection
      title={t('when', 'When')}
      description={t('when-hint', 'Between these dates and, if set, only at these times.')}
    >
      <Dates />
      <Times />
    </SettingsSection>
  );
};
