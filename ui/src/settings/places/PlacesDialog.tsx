import { useMutation } from '@tanstack/react-query';
import { Button, Dialog, Input, Spinner } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Field, SwitchField } from '../../components/Field.tsx';
import { ScopeFields } from '../../components/ScopeFields.tsx';
import { StagePicker } from '../../components/StagePicker.tsx';
import { useMutationHandlers } from '../../lib/mutations.ts';
import type { StagePlaces } from '../../lib/types.ts';
import { client, orpc } from '../../orpc.ts';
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
    <section className="flex flex-col gap-3" aria-labelledby="places-split">
      <h3 id="places-split" className="text-sm font-semibold">
        {t('packages', 'Packages')}
      </h3>
      <Field
        id="places-package-field"
        label={t('package-field', 'Package size field')}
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
      </Field>
      <SwitchField
        label={t('split-packages', 'Split whole packages from loose units')}
        checked={Boolean(draft.split)}
        onChange={(on) => set({ split: on ? blankScope : null })}
      />
      {draft.split && (
        <ScopeFields
          value={draft.split}
          onChange={(patch) => set({ split: { ...blankScope, ...draft.split, ...patch } })}
        />
      )}
    </section>
  );
};

const PrintSection = ({ draft, set }: { draft: PlacesDraft; set: Set }) => {
  const { t } = useTranslation('sales');

  return (
    <section className="flex flex-col gap-3" aria-labelledby="places-print">
      <h3 id="places-print" className="text-sm font-semibold">
        {t('slips', 'Slips')}
      </h3>
      <SwitchField
        label={t('print-slips-in-stage', 'Print slips for deals in this stage')}
        checked={Boolean(draft.print)}
        onChange={(on) => set({ print: on ? blankPrint : null })}
      />
      {draft.print && <PrintFields value={draft.print} onChange={(print) => set({ print })} />}
    </section>
  );
};

/** Adds or changes what entering a stage does to a deal's lines, and the slips it prints. */
export const PlacesDialog = ({
  config,
  onClose,
}: {
  config?: StagePlaces;
  onClose: () => void;
}) => {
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

  const title = config
    ? t('edit-product-places', 'Edit product places')
    : t('new-product-places', 'New product places');

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Content className="max-h-screen max-w-3xl overflow-y-auto">
        <Dialog.Header>
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Description className="sr-only">{title}</Dialog.Description>
        </Dialog.Header>
        <form
          className="flex flex-col gap-6"
          onSubmit={(event) => {
            event.preventDefault();

            if (draft.stageId) save.mutate(draft);
          }}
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
          <Dialog.Footer>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('cancel', 'Cancel')}
            </Button>
            <Button type="submit" disabled={save.isPending || !draft.stageId}>
              {save.isPending && <Spinner size="sm" />}
              {t('save', 'Save')}
            </Button>
          </Dialog.Footer>
        </form>
      </Dialog.Content>
    </Dialog>
  );
};
