import { IconPlus, IconTrash } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Badge, Button, Input, toIsoDay } from 'erxes-ui';
import { useState } from 'react';
import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { DateField } from '~/components/pickers.tsx';
import { FieldGrid, PlainField, SettingField } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { client } from '~/orpc.ts';
import type { PlanDraft } from './draft.ts';
import { ChoiceSetting } from './fields.tsx';
import { SCHEDULE_MOMENTS, usePricingLabels } from './labels.ts';
import { WindowEditor } from './WindowEditor.tsx';

/** Days no window starts on, added with a calendar and removed with ✕. */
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

/** Whether the schedule as typed holds at a checkout and order start the member picks. */
const ScheduleCheck = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlanDraft>();

  const [activeWindows, closedDates, scheduleMoment] = useWatch({
    control,
    name: ['activeWindows', 'closedDates', 'scheduleMoment'],
  });

  const [checkoutAt, setCheckoutAt] = useState('');
  const [orderCreatedAt, setOrderCreatedAt] = useState('');

  const check = useMutation({
    mutationFn: () =>
      client.pricing.scheduleCheck({
        activeWindows,
        closedDates,
        scheduleMoment,
        checkoutAt,
        ...(orderCreatedAt && { orderCreatedAt }),
      }),
  });

  return (
    <div className="flex flex-col gap-2 border-t pt-4">
      <FieldGrid columns={3}>
        <PlainField label={t('checkout-at', 'Checkout at')}>
          <Input
            type="datetime-local"
            value={checkoutAt}
            onChange={(event) => setCheckoutAt(event.target.value)}
          />
        </PlainField>
        <PlainField label={t('order-created-at', 'Order started at')}>
          <Input
            type="datetime-local"
            value={orderCreatedAt}
            onChange={(event) => setOrderCreatedAt(event.target.value)}
          />
        </PlainField>
        <Button
          type="button"
          variant="secondary"
          className="self-end"
          disabled={!checkoutAt || check.isPending}
          onClick={() => check.mutate()}
        >
          {t('check-schedule', 'Check')}
        </Button>
      </FieldGrid>
      {check.error && <p className="text-sm text-destructive-text">{check.error.message}</p>}
      {check.data && (
        <p className="text-sm text-muted-foreground">
          {check.data.active
            ? t('schedule-holds', 'The plan holds ({{zone}}).', { zone: check.data.timeZone })
            : t('schedule-not-holds', 'The plan does not hold ({{zone}}).', {
                zone: check.data.timeZone,
              })}
        </p>
      )}
    </div>
  );
};

/** When the plan holds: inside one of its windows, never on a closed date. No windows: always. */
export const ScheduleSection = () => {
  const { t } = useTranslation('sales');
  const labels = usePricingLabels();
  const { control } = useFormContext<PlanDraft>();
  const { fields, append, remove } = useFieldArray({ control, name: 'activeWindows' });

  return (
    <SettingsSection
      title={t('schedule', 'Schedule')}
      description={t(
        'schedule-hint',
        "Times the plan holds, on the organisation's clock. No times: always.",
      )}
    >
      {fields.map((field, index) => (
        <div key={field.id} className="flex items-start gap-2">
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
      {fields.length > 0 && <ScheduleCheck />}
    </SettingsSection>
  );
};
