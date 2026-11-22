import { useMutation, useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import { ProductSelect } from '~/components/catalogPickers.tsx';
import {
  FieldGrid,
  NumberSetting,
  SettingField,
  SwitchSetting,
} from '~/components/SettingsFields.tsx';
import { SettingsForm, SettingsSection } from '~/components/SettingsPage.tsx';
import { EmptyState } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checkWith } from '~/lib/formCheck.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { GroupInput, ProductGroup } from '~/lib/types.ts';
import { client, orpc } from '~/orpc.ts';
import { EbarimtPage } from './EbarimtHeader.tsx';

type Values = Required<GroupInput>;

const useSchema = () => {
  const { t } = useTranslation('sales');
  const product = z.string().min(1, t('pick-product', 'Pick a product'));

  return z
    .object({
      mainProductId: product,
      subProductId: product,
      order: z.number(t('order-needed', 'A number')),
    })
    .refine((group) => group.mainProductId !== group.subProductId, {
      path: ['subProductId'],
      message: t('sub-product-differs', 'Pick a product other than the main one'),
    });
};

const GroupForm = ({ group, canChange }: { group?: ProductGroup; canChange: boolean }) => {
  const { t } = useTranslation('sales');
  const navigate = useNavigate();

  const form = useForm<Values>({
    defaultValues: {
      mainProductId: group?.mainProductId ?? '',
      subProductId: group?.subProductId ?? '',
      order: group?.order ?? 0,
      active: group?.active ?? true,
    },
    resolver: checkWith(useSchema()),
  });

  const save = useMutation({
    ...useMutationHandlers(
      [orpc.ebarimtGroups.key()],
      () => void navigate(paths.settingsEbarimtGroups),
    ),
    mutationFn: (input: GroupInput) =>
      group
        ? client.ebarimtGroups.update({ id: group.id, group: input })
        : client.ebarimtGroups.create(input),
  });

  const product = (name: 'mainProductId' | 'subProductId', label: string) => (
    <SettingField control={form.control} name={name} label={label}>
      {(field) => (
        <ProductSelect
          label={label}
          empty={t('pick-product', 'Pick a product')}
          className="w-full"
          value={field.value || null}
          onChange={(id) => field.onChange(id ?? '')}
        />
      )}
    </SettingField>
  );

  return (
    <SettingsForm
      form={form}
      canChange={canChange}
      isNew={!group}
      saving={save.isPending}
      onSave={(values) => save.mutate(values)}
    >
      <SettingsSection
        title={t('products', 'Products')}
        description={t(
          'groups-hint',
          'A receipt shows each main product and its sub product as one line.',
        )}
      >
        <FieldGrid>
          {product('mainProductId', t('main-product', 'Main product'))}
          {product('subProductId', t('sub-product', 'Sub product'))}
          <NumberSetting
            control={form.control}
            name="order"
            blank="undefined"
            label={t('order', 'Order')}
          />
        </FieldGrid>
        <SwitchSetting control={form.control} name="active" label={t('active', 'Active')} />
      </SettingsSection>
    </SettingsForm>
  );
};

/** `/sales/settings/ebarimt/groups/:id` (`new` for a blank one): a main product sold with a sub product. */
export const GroupPage = () => {
  const { t } = useTranslation('sales');
  const { id = 'new' } = useParams();
  const canChange = useMe().can('ebarimt.manage');
  const groups = useQuery(orpc.ebarimtGroups.list.queryOptions());
  const group = groups.data?.find((each) => each.id === id);

  return (
    <EbarimtPage
      title={group ? t('edit-group', 'Edit product group') : t('new-group', 'New product group')}
      icon={FIELD_ICONS.product}
      query={groups}
    >
      {id === 'new' || group ? (
        <GroupForm key={group?.updatedAt.toString() ?? 'new'} group={group} canChange={canChange} />
      ) : (
        <EmptyState icon={<FIELD_ICONS.product />} title={t('not-found', 'Not found')} />
      )}
    </EbarimtPage>
  );
};
