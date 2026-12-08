import { IconWallet } from '@tabler/icons-react';
import { Label, Switch, useMoney } from 'erxes-ui';
import { useState } from 'react';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import {
  PaymentRulesPicker,
  type PaymentRow,
  POINTS_RULES,
} from '~/components/PaymentRulesPicker.tsx';
import { MultiPicker } from '~/components/Picker.tsx';
import { NumberSetting } from '~/components/SettingsFields.tsx';
import { paths } from '~/layout/paths.ts';
import { useOrgCurrency } from '~/lib/people.ts';
import type { LoyaltyProgram } from '~/lib/types.ts';
import { NoProgramHint, usePrograms, useReadsPrograms } from './programs.tsx';

/** What a form checks of a programme's row: a least balance in whole points, a share in percent. */
export const usePointsRowRules = () => {
  const { t } = useTranslation('sales');
  const whole = t('whole-number', 'A whole number, 1 or more');
  const percent = t('percent-needed', 'A percent');

  return z.object({
    minBalance: z.int(whole).min(1, whole).nullish(),
    maxShare: z.int(percent).min(1, percent).max(100, percent).nullish(),
  });
};

/**
 * One programme sales may pay from: its name and point value, the least balance and the most of a
 * sale its points pay (sales applies them before core takes the points), its payment rules, and
 * where core changes the programme.
 */
const ProgramLine = ({
  program,
  row,
  index,
}: {
  program: LoyaltyProgram | undefined;
  row: PaymentRow;
  /** The row's place in the form's `paymentTypes`. */
  index: number;
}) => {
  const { t } = useTranslation('sales');
  const money = useMoney();
  const currency = useOrgCurrency();
  const { control } = useFormContext<{ paymentTypes: PaymentRow[] }>();

  return (
    <div className="flex flex-col gap-2 rounded-md border px-3 py-2">
      <div className="flex items-center gap-3">
        <IconWallet className="size-4 shrink-0 text-muted-foreground" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium">{program?.name ?? row.title}</span>
          <span className="truncate text-xs text-muted-foreground">
            {!program
              ? t('program-unavailable', 'This programme is archived or gone')
              : currency
                ? t('point-pays', 'A point pays {{value}}', {
                    value: money(program.pointValue, currency),
                  })
                : null}
          </span>
        </div>
        <PaymentRulesPicker index={index} row={row} offered={POINTS_RULES} />
        {program && (
          <Link
            to={paths.coreLoyaltyProgram(program.id)}
            className="shrink-0 text-xs text-primary hover:underline"
          >
            {t('program-in-core', 'Programme')}
          </Link>
        )}
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <NumberSetting
          control={control}
          name={`paymentTypes.${index}.minBalance`}
          label={t('points-min-balance', 'Least balance')}
          placeholder={t('points-any-balance', 'Any balance')}
          unit={t('points-unit', 'points')}
          min={1}
          step={1}
        />
        <NumberSetting
          control={control}
          name={`paymentTypes.${index}.maxShare`}
          label={t('points-max-share', 'Most of a sale')}
          placeholder={t('points-any-share', 'All of it')}
          unit="%"
          min={1}
          max={100}
          step={1}
        />
      </div>
    </div>
  );
};

/** Turning paying with points on and off, with what it means. */
const PayWithPointsSwitch = ({
  on,
  onChange,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
}) => {
  const { t } = useTranslation('sales');

  return (
    // Laid as `SwitchSetting` lays a setting: the label and hint left, the switch right.
    <div className="flex items-center gap-4">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Label variant="plain" htmlFor="pay-with-points">
          {t('pay-with-points', 'Pay with points')}
        </Label>
        <p className="text-xs text-accent-foreground">
          {t(
            'pay-with-points-hint',
            'Customers pay part of a sale with the points of a loyalty programme, within its row’s least balance and share.',
          )}
        </p>
      </div>
      <Switch id="pay-with-points" checked={on} onCheckedChange={onChange} />
    </div>
  );
};

/**
 * Paying with points: the programmes a pipeline's deals or a POS's orders may pay from, core's
 * that list Sales. Each is a payment row keyed by its programme, with the rules sales applies.
 */
export const ProgramPayments = ({
  rows,
  onChange,
}: {
  /** The form's payment types; the programmes' rows are those with a `programId`. */
  rows: PaymentRow[];
  /** Sets the programmes' rows. */
  onChange: (programRows: PaymentRow[]) => void;
}) => {
  const { t } = useTranslation('sales');
  const visible = useReadsPrograms();
  const programs = usePrograms();

  // Turned on with no programme picked yet still shows the picker.
  const [opened, setOpened] = useState(false);

  if (!visible) return null;

  const all = programs.data ?? [];
  const programRows = rows.flatMap((row, index) => (row.programId ? [{ row, index }] : []));
  const on = opened || programRows.length > 0;
  const offered = all.filter((program) => !program.archived);

  const pick = (ids: string[]) =>
    onChange(
      ids.map(
        (programId) =>
          rows.find((row) => row.programId === programId) ?? {
            programId,
            title: all.find((program) => program.id === programId)?.name ?? '',
          },
      ),
    );

  return (
    <div className="flex flex-col gap-3 border-t pt-4">
      <PayWithPointsSwitch
        on={on}
        onChange={(next) => {
          setOpened(next);

          if (!next) onChange([]);
        }}
      />
      {on && programs.isSuccess && !offered.length && (
        <p className="text-xs text-accent-foreground">
          <NoProgramHint />
        </p>
      )}
      {on && (
        <MultiPicker
          variant="outline"
          className="w-full sm:w-96"
          label={t('programs', 'Programmes')}
          placeholder={t('choose-programs', 'Choose programmes')}
          loading={programs.isLoading}
          options={offered.map((program) => ({ value: program.id, label: program.name }))}
          values={programRows.flatMap(({ row }) => (row.programId ? [row.programId] : []))}
          onChange={pick}
        />
      )}
      {on &&
        programRows.map(({ row, index }) => (
          <ProgramLine
            key={row.programId}
            row={row}
            index={index}
            program={all.find((program) => program.id === row.programId && !program.archived)}
          />
        ))}
    </div>
  );
};
