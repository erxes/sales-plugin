import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMe } from '../../lib/me.ts';
import { useProducts } from '../../lib/people.ts';
import { useMutationHandlers } from '../../lib/mutations.ts';
import type { ProductGroup } from '../../lib/types.ts';
import { orpc } from '../../orpc.ts';
import { GroupDialog } from './GroupDialog.tsx';
import { SettingsList, SettingsRow } from '../../components/SettingsList.tsx';

/** Main products sold with a sub product, which a receipt shows as one line. */
export const Groups = () => {
  const { t } = useTranslation('sales');
  const canChange = useMe().can('ebarimt.manage');
  const groups = useQuery(orpc.ebarimtGroups.list.queryOptions());

  const products = useProducts(
    (groups.data ?? []).flatMap((group) => [group.mainProductId, group.subProductId]),
  );

  const [editing, setEditing] = useState<{ group?: ProductGroup } | null>(null);

  const remove = useMutation(
    orpc.ebarimtGroups.remove.mutationOptions(useMutationHandlers([orpc.ebarimtGroups.key()])),
  );

  const nameOf = (id: string) => products.get(id)?.name ?? id;

  return (
    <>
      <SettingsList
        canChange={canChange}
        hint={t(
          'groups-hint',
          'A receipt shows each main product and its sub product as one line.',
        )}
        addLabel={t('add-group', 'Add group')}
        onAdd={() => setEditing({})}
        loading={groups.isPending}
        error={groups.error}
        retry={() => void groups.refetch()}
        empty={groups.data?.length === 0 ? t('no-groups', 'No product groups yet.') : null}
      >
        {groups.data?.map((group) => (
          <SettingsRow
            canChange={canChange}
            key={group.id}
            title={`${nameOf(group.mainProductId)} + ${nameOf(group.subProductId)}`}
            detail={group.active ? t('active', 'Active') : t('inactive', 'Inactive')}
            onEdit={() => setEditing({ group })}
            onRemove={() => remove.mutate({ id: group.id })}
          />
        ))}
      </SettingsList>
      {editing && <GroupDialog group={editing.group} onClose={() => setEditing(null)} />}
    </>
  );
};
