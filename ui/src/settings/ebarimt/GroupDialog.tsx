import { useMutation } from '@tanstack/react-query';
import { Button, Dialog, Input, Spinner } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Field, SwitchField } from '../../components/Field.tsx';
import { ProductSelect } from '../../components/catalogPickers.tsx';
import { useMutationHandlers } from '../../lib/mutations.ts';
import type { GroupInput, ProductGroup } from '../../lib/types.ts';
import { client, orpc } from '../../orpc.ts';

/** Adds or changes a main product sold with a sub product as one receipt line. */
export const GroupDialog = ({ group, onClose }: { group?: ProductGroup; onClose: () => void }) => {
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

  const title = group ? t('edit-group', 'Edit product group') : t('new-group', 'New product group');

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Content className="max-w-lg">
        <Dialog.Header>
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Description className="sr-only">{title}</Dialog.Description>
        </Dialog.Header>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();

            if (valid) save.mutate(draft);
          }}
        >
          <Field label={t('main-product', 'Main product')}>
            <ProductSelect
              label={t('main-product', 'Main product')}
              empty={t('pick-product', 'Pick a product')}
              className="w-full"
              value={draft.mainProductId || null}
              onChange={(id) => set({ mainProductId: id ?? '' })}
            />
          </Field>
          <Field label={t('sub-product', 'Sub product')}>
            <ProductSelect
              label={t('sub-product', 'Sub product')}
              empty={t('pick-product', 'Pick a product')}
              className="w-full"
              value={draft.subProductId || null}
              onChange={(id) => set({ subProductId: id ?? '' })}
            />
          </Field>
          <Field id="group-order" label={t('order', 'Order')}>
            <Input
              id="group-order"
              type="number"
              value={draft.order ?? 0}
              onChange={(event) => set({ order: Number(event.target.value) })}
            />
          </Field>
          <SwitchField
            label={t('active', 'Active')}
            checked={draft.active ?? true}
            onChange={(active) => set({ active })}
          />
          <Dialog.Footer>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('cancel', 'Cancel')}
            </Button>
            <Button type="submit" disabled={save.isPending || !valid}>
              {save.isPending && <Spinner size="sm" />}
              {t('save', 'Save')}
            </Button>
          </Dialog.Footer>
        </form>
      </Dialog.Content>
    </Dialog>
  );
};
