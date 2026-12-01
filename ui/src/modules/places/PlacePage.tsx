import { IconPackages, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, useConfirm } from 'erxes-ui';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { SettingsPage } from '~/components/SettingsPage.tsx';
import { SettingsTabs } from '~/components/SettingsTabs.tsx';
import { EmptyState } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { checkWith } from '~/lib/formCheck.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers, useRemoveHandlers } from '~/lib/mutations.ts';
import type { StagePlaces } from '~/lib/types.ts';
import { client, orpc } from '~/orpc.ts';
import { usePlaceTabs } from './PlaceTabs.tsx';
import {
  PLACE_FIELD_TABS,
  type PlacesDraft,
  placesDraftOf,
  placesInputOf,
  placesSchema,
} from './placesDraft.ts';

/** What the form checks, in the member's language. */
const useSchema = () => {
  const { t } = useTranslation('sales');

  return placesSchema({
    stage: t('stage-needed', 'Pick a stage'),
    place: t('place-needed', 'Pick a branch or a department'),
    quantity: t('quantity-range-needed', 'Make it more than the lowest quantity'),
    price: t('price-range-needed', 'Make it more than the lowest unit price'),
  });
};

/** Deletes the stage's places, asking first; deals keep where their lines went. */
const DeletePlaces = ({ config }: { config: StagePlaces }) => {
  const { t } = useTranslation('sales');
  const navigate = useNavigate();
  const { confirm } = useConfirm();

  const remove = useMutation(
    orpc.places.remove.mutationOptions(
      useRemoveHandlers([orpc.places.key()], () => void navigate(paths.settingsPlaces)),
    ),
  );

  return (
    <Button
      variant="ghost"
      tone="destructive"
      disabled={remove.isPending}
      onClick={() =>
        void confirm({
          message: t('remove-confirm', 'Delete {{name}}?', { name: config.stageName }),
          options: {
            description: t(
              'delete-places-hint',
              'Deals entering the stage keep their lines as they are. Lines placed before stay where they went.',
            ),
          },
        }).then(() => remove.mutate({ id: config.id }))
      }
    >
      <IconTrash />
      {t('delete', 'Delete')}
    </Button>
  );
};

/** The stage's tabs in one form, saved by its bar, then trying the rules. */
const PlaceForm = ({ config, canChange }: { config?: StagePlaces; canChange: boolean }) => {
  const { t } = useTranslation('sales');
  const navigate = useNavigate();

  const form = useForm<PlacesDraft>({
    defaultValues: placesDraftOf(config),
    resolver: checkWith(useSchema()),
  });

  const { tabs, actions } = usePlaceTabs(form);

  const save = useMutation({
    ...useMutationHandlers([orpc.places.key()], () => void navigate(paths.settingsPlaces)),
    // One setting per stage: moving it to another stage drops the old one.
    mutationFn: async (input: PlacesDraft) => {
      const saved = await client.places.save(placesInputOf(input));

      if (config && config.stageId !== input.stageId) await client.places.remove({ id: config.id });

      return saved;
    },
  });

  return (
    <SettingsTabs
      label={config?.stageName ?? t('new-product-places', 'New product places')}
      form={form}
      canChange={canChange}
      isNew={!config}
      saving={save.isPending}
      onSave={(values) => save.mutate(values)}
      fieldTabs={PLACE_FIELD_TABS}
      tabs={tabs}
      actions={actions}
    />
  );
};

/**
 * `/sales/settings/places/:id` (`new` for a blank one): what entering a stage does to a deal's
 * lines, tab by tab: the stage, packages, places and slips, then trying the rules.
 */
export const PlacePage = () => {
  const { t } = useTranslation('sales');
  const { id = 'new' } = useParams();
  const canChange = useMe().can('pipeline.manage');
  const configs = useQuery(orpc.places.list.queryOptions());
  const config = configs.data?.find((each) => each.id === id);
  const found = id === 'new' || config;

  return (
    <SettingsPage
      parent={{
        label: t('product-places', 'Product places'),
        to: paths.settingsPlaces,
        icon: IconPackages,
      }}
      title={
        config
          ? t('edit-product-places', 'Edit product places')
          : t('new-product-places', 'New product places')
      }
      actions={config && canChange && <DeletePlaces config={config} />}
      query={configs}
      tabbed={Boolean(found)}
    >
      {found ? (
        <PlaceForm
          key={config?.updatedAt.toString() ?? 'new'}
          config={config}
          canChange={canChange}
        />
      ) : (
        <EmptyState icon={<IconPackages />} title={t('not-found', 'Not found')} />
      )}
    </SettingsPage>
  );
};
