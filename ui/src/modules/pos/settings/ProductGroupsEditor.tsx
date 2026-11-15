import { IconArrowDown, IconArrowUp, IconPlus, IconTrash } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, Input, Spinner } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CategoriesPicker, ProductsPicker } from '~/components/catalogPickers.tsx';
import { FormRow } from '~/components/FormSheet.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { moved, patched, without } from '~/lib/list.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { PosDetail } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { type GroupDraft, groupsOf } from './posDraft.ts';

const Pickers = ({
  group,
  onChange,
}: {
  group: GroupDraft;
  onChange: (patch: Partial<GroupDraft>) => void;
}) => {
  const { t } = useTranslation('sales');
  const none = t('none', 'None');

  return (
    <span className="flex flex-col gap-1">
      <FormRow label={t('categories', 'Categories')} icon={FIELD_ICONS.category}>
        <CategoriesPicker
          label={t('categories', 'Categories')}
          empty={none}
          value={group.categoryIds ?? []}
          onChange={(categoryIds) => onChange({ categoryIds })}
        />
      </FormRow>
      <FormRow label={t('excluded-categories', 'Except categories')} icon={FIELD_ICONS.category}>
        <CategoriesPicker
          label={t('excluded-categories', 'Except categories')}
          empty={none}
          value={group.excludedCategoryIds ?? []}
          onChange={(excludedCategoryIds) => onChange({ excludedCategoryIds })}
        />
      </FormRow>
      <FormRow label={t('products', 'Products')} icon={FIELD_ICONS.product}>
        <ProductsPicker
          label={t('products', 'Products')}
          empty={none}
          value={group.productIds ?? []}
          onChange={(productIds) => onChange({ productIds })}
        />
      </FormRow>
      <FormRow label={t('excluded-products', 'Except products')} icon={FIELD_ICONS.product}>
        <ProductsPicker
          label={t('excluded-products', 'Except products')}
          empty={none}
          value={group.excludedProductIds ?? []}
          onChange={(excludedProductIds) => onChange({ excludedProductIds })}
        />
      </FormRow>
    </span>
  );
};

const GroupCard = ({
  group,
  first,
  last,
  onChange,
  onMove,
  onRemove,
}: {
  group: GroupDraft;
  first: boolean;
  last: boolean;
  onChange: (patch: Partial<GroupDraft>) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('sales');

  return (
    <fieldset className="flex flex-col gap-3 rounded-xl border p-4">
      <span className="flex items-center gap-2">
        <Input
          aria-label={t('group-name', 'Group name')}
          className="h-8 flex-1"
          required
          maxLength={200}
          value={group.name}
          onChange={(event) => onChange({ name: event.target.value })}
        />
        <Button
          variant="ghost"
          size="icon"
          disabled={first}
          aria-label={t('move-up', 'Move {{name}} up', { name: group.name })}
          onClick={() => onMove(-1)}
        >
          <IconArrowUp className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          disabled={last}
          aria-label={t('move-down', 'Move {{name}} down', { name: group.name })}
          onClick={() => onMove(1)}
        >
          <IconArrowDown className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('remove-group', 'Remove {{name}}', { name: group.name })}
          onClick={onRemove}
        >
          <IconTrash className="size-4" />
        </Button>
      </span>
      <Pickers group={group} onChange={onChange} />
    </fieldset>
  );
};

/** The till's menu sections: core products picked by category and id, in order. */
export const ProductGroupsEditor = ({ pos }: { pos: PosDetail }) => {
  const { t } = useTranslation('sales');
  const [groups, setGroups] = useState(() => groupsOf(pos.productGroups));

  const save = useMutation(
    orpc.pos.setProductGroups.mutationOptions(useMutationHandlers([orpc.pos.key()])),
  );

  return (
    <form
      className="flex max-w-3xl flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(
          { posId: pos.id, groups },
          { onSuccess: (saved) => setGroups(groupsOf(saved)) },
        );
      }}
    >
      <p className="text-sm text-muted-foreground">
        {t(
          'groups-hint',
          'Each group is a section of the till’s menu. A category includes its subcategories.',
        )}
      </p>
      {groups.map((group, index) => (
        <GroupCard
          key={group.id ?? `new-${index}`}
          group={group}
          first={index === 0}
          last={index === groups.length - 1}
          onChange={(patch) => setGroups(patched(groups, index, patch))}
          onMove={(by) => setGroups(moved(groups, index, by))}
          onRemove={() => setGroups(without(groups, index))}
        />
      ))}
      <span className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setGroups([...groups, { name: '' }])}
        >
          <IconPlus className="size-4" />
          {t('add-group', 'Add group')}
        </Button>
        <Button
          type="submit"
          size="sm"
          className="ml-auto"
          disabled={save.isPending || groups.some((group) => !group.name.trim())}
        >
          {save.isPending && <Spinner size="sm" />}
          {t('save-menu', 'Save menu')}
        </Button>
      </span>
    </form>
  );
};
