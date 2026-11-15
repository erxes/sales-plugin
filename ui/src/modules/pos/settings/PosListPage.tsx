import { IconBuildingStore, IconKey, IconPlus, IconWorld } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Badge, Button, PageContainer, PageSubHeader } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { column, CursorTable, NameCell } from '~/components/CursorTable.tsx';
import { NameSheet } from '~/components/NameSheet.tsx';
import { SettingsHeader } from '~/components/SettingsTable.tsx';
import { EmptyState } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { usePanel } from '~/lib/panel.ts';
import type { Pos } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { TokenSheet } from './TokenSheet.tsx';

const useColumns = () => {
  const { t } = useTranslation('sales');
  const navigate = useNavigate();

  return [
    column<Pos>('name', t('name', 'Name'), FIELD_ICONS.name, 320, (pos) => (
      <NameCell onOpen={() => void navigate(paths.settingsPos(pos.id))}>{pos.name}</NameCell>
    )),
    column<Pos>('online', t('pos-online', 'Online'), IconWorld, 120, (pos) => (
      <span className="flex h-8 items-center px-2">
        {pos.isOnline && <Badge variant="info">{t('pos-online', 'Online')}</Badge>}
      </span>
    )),
    column<Pos>('token', t('client-token', 'Client token'), IconKey, 160, (pos) => (
      <span className="flex h-8 items-center px-2">
        {!pos.tokenIssuedAt && <Badge variant="warning">{t('no-token', 'No token')}</Badge>}
      </span>
    )),
  ];
};

/** Every POS, and a new one (`?pos=new`): its token shows once, then its settings open. */
export const PosListPage = () => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const navigate = useNavigate();
  const list = useQuery(orpc.pos.list.queryOptions({ input: {} }));
  const panel = usePanel('pos');
  const [created, setCreated] = useState<{ id: string; token: string } | null>(null);
  const columns = useColumns();

  const create = useMutation(
    orpc.pos.create.mutationOptions(useMutationHandlers([orpc.pos.key()])),
  );

  const add = me.can('pos.manage') ? () => panel.open('new') : undefined;
  const rows = list.data ?? [];

  return (
    <PageContainer>
      <SettingsHeader
        title={t('point-of-sale', 'Point of sale')}
        icon={IconBuildingStore}
        addLabel={t('add-pos', 'Add POS')}
        onAdd={add}
      />
      <PageSubHeader className="items-center">
        <span className="text-sm font-medium text-muted-foreground">
          {list.data ? t('pos-count', '{{count}} POS', { count: rows.length }) : ''}
        </span>
      </PageSubHeader>
      <CursorTable
        tableId="sales_pos"
        columns={columns}
        rows={rows}
        loading={list.isPending}
        error={list.error}
        retry={() => void list.refetch()}
        filtered={false}
        empty={
          <EmptyState
            icon={<IconBuildingStore />}
            title={t('no-pos', 'No POS yet')}
            description={t(
              'no-pos-hint',
              'A POS is a till, kiosk or web shop that runs the POS app and sends its orders here.',
            )}
            action={
              add && (
                <Button onClick={add}>
                  <IconPlus />
                  {t('add-pos', 'Add POS')}
                </Button>
              )
            }
          />
        }
      />
      {panel.isNew && add && (
        <NameSheet
          title={t('new-pos', 'New POS')}
          saving={create.isPending}
          onClose={panel.close}
          onSave={(name) =>
            create.mutate(
              { name },
              {
                onSuccess: (pos) => {
                  panel.close();
                  setCreated({ id: pos.id, token: pos.token });
                },
              },
            )
          }
        />
      )}
      {created && (
        <TokenSheet
          token={created.token}
          onClose={() => void navigate(paths.settingsPos(created.id))}
        />
      )}
    </PageContainer>
  );
};
