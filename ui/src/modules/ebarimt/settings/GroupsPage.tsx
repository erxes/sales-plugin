import { IconPlus } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, PageContainer } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { SettingsTable } from '~/components/SettingsTable.tsx';
import { EmptyState } from '~/components/States.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { usePanel } from '~/lib/panel.ts';
import { useProducts } from '~/lib/people.ts';
import { orpc } from '~/orpc.ts';
import { EbarimtHeader } from './EbarimtHeader.tsx';
import { GroupSheet } from './GroupSheet.tsx';

/** `/sales/settings/ebarimt/groups`: main products sold with a sub product, one receipt line. */
export const GroupsPage = () => {
  const { t } = useTranslation('sales');
  const canChange = useMe().can('ebarimt.manage');
  const groups = useQuery(orpc.ebarimtGroups.list.queryOptions());
  const all = groups.data ?? [];
  const products = useProducts(all.flatMap((group) => [group.mainProductId, group.subProductId]));
  const panel = usePanel('group');

  const remove = useMutation(
    orpc.ebarimtGroups.remove.mutationOptions(useMutationHandlers([orpc.ebarimtGroups.key()])),
  );

  const nameOf = (id: string) => products.get(id)?.name ?? id;
  const add = canChange ? () => panel.open('new') : undefined;
  const editing = all.find((group) => group.id === panel.openId);

  const rows = all.map((group) => ({
    id: group.id,
    title: `${nameOf(group.mainProductId)} + ${nameOf(group.subProductId)}`,
    detail: group.active ? t('active', 'Active') : t('inactive', 'Inactive'),
  }));

  return (
    <PageContainer>
      <EbarimtHeader
        title={t('product-groups', 'Product groups')}
        addLabel={t('add-group', 'Add group')}
        onAdd={add}
      />
      <SettingsTable
        tableId="sales_ebarimt_groups"
        rows={rows}
        count={t('group-count', '{{count}} groups', { count: rows.length })}
        canChange={canChange}
        nameLabel={t('products', 'Products')}
        detailLabel={t('status', 'Status')}
        onOpen={panel.open}
        onRemove={(id) => remove.mutate({ id })}
        loading={groups.isPending}
        error={groups.error}
        retry={() => void groups.refetch()}
        empty={
          <EmptyState
            icon={<FIELD_ICONS.product />}
            title={t('no-groups', 'No product groups yet')}
            description={t(
              'groups-hint',
              'A receipt shows each main product and its sub product as one line.',
            )}
            action={
              add && (
                <Button onClick={add}>
                  <IconPlus />
                  {t('add-group', 'Add group')}
                </Button>
              )
            }
          />
        }
      />
      {canChange && (panel.isNew || editing) && (
        <GroupSheet key={panel.openId} group={editing} onClose={panel.close} />
      )}
    </PageContainer>
  );
};
