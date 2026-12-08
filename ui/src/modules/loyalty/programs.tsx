import { tiersByThreshold } from '@erxes/core-contract';
import { useQuery } from '@tanstack/react-query';
import { type Control, type FieldPathByValue, type FieldValues, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Picker } from '~/components/Picker.tsx';
import { SettingField } from '~/components/SettingsFields.tsx';
import { paths } from '~/layout/paths.ts';
import { useMe } from '~/lib/me.ts';
import type { LoyaltyProgram } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

// Loyalty programmes are core's: Settings › Loyalty programmes sets them up, and each lists the
// plugins that use it. Sales' campaigns, rules, rewards and payment types pick from the ones that
// list Sales. Core moves the tiers of a programme with thresholds, so sales sets only the others'.

/** Who the API lets read the programmes (`loyaltyPrograms.list`): the members who pick one. */
const PICKERS = [
  'loyalty.view',
  'loyalty_campaign.manage',
  'loyalty_assignment.manage',
  'voucher.manage',
  'coupon.manage',
  'pipeline.manage',
  'pos.manage',
] as const;

/** The member may read the programmes; the API refuses the others. */
export const useReadsPrograms = () => {
  const me = useMe();

  return PICKERS.some((action) => me.sees(action));
};

/** Core's programmes that list Sales, archived ones marked; few, so one query serves every form. */
export const usePrograms = () =>
  useQuery({ ...orpc.loyaltyPrograms.list.queryOptions(), enabled: useReadsPrograms() });

/** The programme `programId` names, while core lists it for Sales. */
export const useProgram = (programId: string | null | undefined) =>
  usePrograms().data?.find((program) => program.id === programId);

/** The tiers of the programme `programId` names, lowest first: a form's tier columns and bands. */
export const useProgramTiers = (programId: string | null | undefined) =>
  useProgram(programId)?.tiers ?? [];

/** A programme whose tiers sales sets: it has tiers, and no thresholds move them in core. */
export const setsTiers = (program: LoyaltyProgram) =>
  program.tiers.length > 0 && !tiersByThreshold(program.tiers);

/**
 * The live programmes `fits` keeps, as picker options. `none` once core has answered with none to
 * offer, so the form can say where to add one (`NoProgramHint`).
 */
export const useProgramOptions = (fits: (program: LoyaltyProgram) => boolean = () => true) => {
  const programs = usePrograms();

  const options = (programs.data ?? [])
    .filter((program) => !program.archived && fits(program))
    .map((program) => ({ value: program.id, label: program.name }));

  return {
    options,
    loading: programs.isLoading,
    loaded: programs.isSuccess,
    none: programs.isSuccess && !options.length,
  };
};

const linkClass = 'text-primary-text underline-offset-4 hover:underline';

/**
 * What to do when a picker has no programme to offer: add one in core's Settings › Loyalty
 * programmes, with Sales in its plugins; `tiers` asks for tiers without thresholds. Inline, for a
 * field's hint.
 */
export const NoProgramHint = ({ tiers = false }: { tiers?: boolean }) => {
  const { t } = useTranslation('sales');

  return (
    <>
      {tiers
        ? t('no-tier-program-to-pick', 'No programme with tiers that sales sets.')
        : t('no-program-to-pick', 'No programme to pick.')}{' '}
      <Link to={paths.coreLoyalty} className={linkClass}>
        {tiers
          ? t(
              'add-tier-program-in-core',
              'In Settings › Loyalty programmes, give a programme tiers without minimum points and include Sales in its plugins.',
            )
          : t(
              'add-program-in-core',
              'Add one in Settings › Loyalty programmes and include Sales in its plugins.',
            )}
      </Link>
    </>
  );
};

/** Where core keeps the programmes, for a page that names them. */
export const ProgramsLink = () => {
  const { t } = useTranslation('sales');

  return (
    <Link to={paths.coreLoyalty} className={linkClass}>
      {t('manage-loyalty', 'Manage in Settings › Loyalty programmes')}
    </Link>
  );
};

/**
 * A form's programme, one of the live programmes `fits` keeps (`tiers`: those whose tiers sales
 * sets). With none to offer it says where to add one; a programme the form holds that is no
 * longer offered says to pick another. `onPicked` runs after a pick, to clear what the old
 * programme decided.
 */
export const ProgramSetting = <T extends FieldValues>({
  control,
  name,
  label,
  description,
  tiers = false,
  fits = tiers ? setsTiers : undefined,
  onPicked,
}: {
  control: Control<T>;
  name: FieldPathByValue<T, string | null>;
  label: string;
  description?: string;
  tiers?: boolean;
  fits?: (program: LoyaltyProgram) => boolean;
  onPicked?: (programId: string | null) => void;
}) => {
  const { t } = useTranslation('sales');
  const { options, loading, loaded, none } = useProgramOptions(fits);
  const value = useWatch({ control, name });
  const picked = typeof value === 'string' && value ? value : null;
  const gone = loaded && picked !== null && !options.some((option) => option.value === picked);

  const hint = none ? (
    <NoProgramHint tiers={tiers} />
  ) : gone ? (
    t('program-not-offered', 'Its programme is archived or no longer offered here: pick another.')
  ) : (
    description
  );

  return (
    <SettingField control={control} name={name} label={label} description={hint}>
      {(field) => (
        <Picker
          variant="outline"
          className="w-full"
          label={label}
          placeholder={t('pick-program', 'Pick a programme')}
          loading={loading}
          disabled={none}
          options={options}
          value={typeof field.value === 'string' ? field.value : null}
          onChange={(next) => {
            field.onChange(next);
            onPicked?.(next);
          }}
        />
      )}
    </SettingField>
  );
};
