import { IconPackages, IconPrinter } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Input } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormRow, FormSection, FormSheet, SwitchRow } from '~/components/FormSheet.tsx';
import { ScopeFields } from '~/components/ScopeFields.tsx';
import { StagePicker } from '~/components/StagePicker.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { StagePlaces } from '~/lib/types.ts';
import { client, orpc } from '~/orpc.ts';
import { PlaceRules } from './PlaceRules.tsx';
import {
  blankPrint,
  blankScope,
  type PlacesDraft,
  placesDraftOf,
  placesInputOf,
} from './placesDraft.ts';
import { PrintFields } from './PrintFields.tsx';

type Set = (patch: Partial<PlacesDraft>) => void;

/** Splitting whole packages from loose units, by the product's package size field. */
const SplitSection = ({ draft, set }: { draft: PlacesDraft; set: Set }) => {
  const { t } = useTranslation('sales');

  return (
    <FormSection title={t('packages', 'Packages')}>
      <FormRow
        id="places-package-field"
        label={t('package-field', 'Package size field')}
        icon={FIELD_ICONS.product}
        hint={t(
          'package-field-hint',
          'The product custom field that holds how many units make a package, such as 12 for a 12-pack.',
        )}
      >
        <Input
          id="places-package-field"
          maxLength={100}
          value={draft.packageField}
          onChange={(event) => set({ packageField: event.target.value })}
        />
      </FormRow>
      <SwitchRow
        label={t('split', 'Split')}
        icon={IconPackages}
        text={t('split-packages', 'Split whole packages from loose units')}
        checked={Boolean(draft.split)}
        onChange={(on) => set({ split: on ? blankScope : null })}
      />
      {draft.split && (
        <ScopeFields
          value={draft.split}
          onChange={(patch) => set({ split: { ...blankScope, ...draft.split, ...patch } })}
        />
      )}
    </FormSection>
  );
};

const PrintSection = ({ draft, set }: { draft: PlacesDraft; set: Set }) => {
  const { t } = useTranslation('sales');

  return (
    <FormSection title={t('slips', 'Slips')}>
      <SwitchRow
        label={t('print', 'Print')}
        icon={IconPrinter}
        text={t('print-slips-in-stage', 'Print slips for deals in this stage')}
        checked={Boolean(draft.print)}
        onChange={(on) => set({ print: on ? blankPrint : null })}
      />
      {draft.print && <PrintFields value={draft.print} onChange={(print) => set({ print })} />}
    </FormSection>
  );
};

/**
 * Adds or changes what entering a stage does to a deal's lines, and the slips
 * it prints, in the side panel (`?place=new|<id>`).
 */
export const PlacesSheet = ({ config, onClose }: { config?: StagePlaces; onClose: () => void }) => {
  const { t } = useTranslation('sales');
  const [pipelineId, setPipelineId] = useState(config?.pipelineId ?? null);
  const [draft, setDraft] = useState(() => placesDraftOf(config));
  const set: Set = (patch) => setDraft((current) => ({ ...current, ...patch }));

  const save = useMutation({
    ...useMutationHandlers([orpc.places.key()], onClose),
    // One setting per stage: moving it to another stage drops the old one.
    mutationFn: async (input: PlacesDraft) => {
      const saved = await client.places.save(placesInputOf(input));

      if (config && config.stageId !== input.stageId) await client.places.remove({ id: config.id });

      return saved;
    },
  });

  return (
    <FormSheet
      size="xl"
      title={
        config
          ? t('edit-product-places', 'Edit product places')
          : t('new-product-places', 'New product places')
      }
      saving={save.isPending}
      canSave={Boolean(draft.stageId)}
      onSave={() => save.mutate(draft)}
      onClose={onClose}
    >
      <StagePicker
        pipelineId={pipelineId}
        stageId={draft.stageId}
        onPipeline={(next) => {
          setPipelineId(next);
          set({ stageId: '' });
        }}
        onStage={(stageId) => set({ stageId })}
      />
      <SplitSection draft={draft} set={set} />
      <PlaceRules value={draft.places} onChange={(places) => set({ places })} />
      <PrintSection draft={draft} set={set} />
    </FormSheet>
  );
};
