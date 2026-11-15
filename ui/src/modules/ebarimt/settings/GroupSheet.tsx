import { IconSortAscending } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Input } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormRow, FormSheet, SwitchRow } from '~/components/FormSheet.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { ProductSelect } from '~/components/catalogPickers.tsx';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { GroupInput, ProductGroup } from '~/lib/types.ts';
import { client, orpc } from '~/orpc.ts';

/** Adds or changes a main product sold with a sub product as one receipt line (`?group=new|<id>`). */
export const GroupSheet = ({ group, onClose }: { group?: ProductGroup; onClose: () => void }) => {
  const { t } = useTranslation('sales');

  const [draft, setDraft] = useState<GroupInput>(() => ({
    mainProductId: group?.mainProductId ?? '',
    subProductId: group?.subProductId ?? '',
    order: group?.order ?? 0,
    active: group?.active ?? true,
  }));

  const set = (patch: Partial<GroupInput>) => setDraft((current) => ({ ...current, ...patch }));

  const save = useMutation({
    ...useMutationHandlers([orpc.ebarimtGroups.key()], onClose),
    mutationFn: (input: GroupInput) =>
      group
        ? client.ebarimtGroups.update({ id: group.id, group: input })
        : client.ebarimtGroups.create(input),
  });

  const valid =
    draft.mainProductId && draft.subProductId && draft.mainProductId !== draft.subProductId;

  return (
    <FormSheet
      title={group ? t('edit-group', 'Edit product group') : t('new-group', 'New product group')}
      saving={save.isPending}
      canSave={Boolean(valid)}
      onSave={() => save.mutate(draft)}
      onClose={onClose}
    >
      <FormRow label={t('main-product', 'Main product')} icon={FIELD_ICONS.product}>
        <ProductSelect
          label={t('main-product', 'Main product')}
          empty={t('pick-product', 'Pick a product')}
          className="w-full"
          value={draft.mainProductId || null}
          onChange={(id) => set({ mainProductId: id ?? '' })}
        />
      </FormRow>
      <FormRow label={t('sub-product', 'Sub product')} icon={FIELD_ICONS.product}>
        <ProductSelect
          label={t('sub-product', 'Sub product')}
          empty={t('pick-product', 'Pick a product')}
          className="w-full"
          value={draft.subProductId || null}
          onChange={(id) => set({ subProductId: id ?? '' })}
        />
      </FormRow>
      <FormRow id="group-order" label={t('order', 'Order')} icon={IconSortAscending}>
        <Input
          id="group-order"
          type="number"
          value={draft.order ?? 0}
          onChange={(event) => set({ order: Number(event.target.value) })}
        />
      </FormRow>
      <SwitchRow
        label={t('active', 'Active')}
        icon={FIELD_ICONS.status}
        checked={draft.active ?? true}
        onChange={(active) => set({ active })}
      />
    </FormSheet>
  );
};
