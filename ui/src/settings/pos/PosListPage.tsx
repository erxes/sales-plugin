import { IconBuildingStore, IconChevronRight, IconPlus } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Badge, Button, PageContainer, PageHeader } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { NameDialog } from '../../components/NameDialog.tsx';
import { EmptyState, ErrorState, Loading } from '../../components/States.tsx';
import { paths } from '../../layout/paths.ts';
import { useMe } from '../../lib/me.ts';
import { useMutationHandlers } from '../../lib/mutations.ts';
import type { Pos } from '../../lib/types.ts';
import { orpc } from '../../orpc.ts';
import { TokenDialog } from './TokenDialog.tsx';

const PosRow = ({ pos }: { pos: Pos }) => {
  const { t } = useTranslation('sales');

  return (
    <li>
      <Link
        to={paths.settingsPos(pos.id)}
        className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-muted/50"
      >
        <span className="flex-1 font-medium">{pos.name}</span>
        {pos.isOnline && <Badge variant="info">{t('pos-online', 'Online')}</Badge>}
        {!pos.tokenIssuedAt && <Badge variant="warning">{t('no-token', 'No token')}</Badge>}
        <IconChevronRight className="size-4 text-muted-foreground" />
      </Link>
    </li>
  );
};

/** Every POS, and a new one: its token shows once, then its settings open. */
export const PosListPage = () => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const navigate = useNavigate();
  const list = useQuery(orpc.pos.list.queryOptions({ input: {} }));
  const [adding, setAdding] = useState(false);
  const [created, setCreated] = useState<{ id: string; token: string } | null>(null);

  const create = useMutation(
    orpc.pos.create.mutationOptions(useMutationHandlers([orpc.pos.key()])),
  );

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start>
          <h1 className="text-sm font-semibold">{t('point-of-sale', 'Point of sale')}</h1>
        </PageHeader.Start>
        {me.can('pos.manage') && (
          <PageHeader.End>
            <Button size="sm" onClick={() => setAdding(true)}>
              <IconPlus className="size-4" />
              {t('add-pos', 'Add POS')}
            </Button>
          </PageHeader.End>
        )}
      </PageHeader>
      <div className="styled-scroll flex min-h-0 flex-1 flex-col overflow-y-auto p-6">
        {list.isPending && <Loading />}
        {list.error && <ErrorState error={list.error} retry={() => void list.refetch()} />}
        {list.data?.length === 0 && (
          <EmptyState
            icon={<IconBuildingStore />}
            title={t('no-pos', 'No POS yet')}
            description={t(
              'no-pos-hint',
              'A POS is a till, kiosk or web shop that runs the POS app and sends its orders here.',
            )}
          />
        )}
        {list.data && list.data.length > 0 && (
          <ul
            className="divide-y rounded-xl border"
            aria-label={t('point-of-sale', 'Point of sale')}
          >
            {list.data.map((pos) => (
              <PosRow key={pos.id} pos={pos} />
            ))}
          </ul>
        )}
      </div>
      {adding && (
        <NameDialog
          title={t('new-pos', 'New POS')}
          saving={create.isPending}
          onClose={() => setAdding(false)}
          onSave={(name) =>
            create.mutate(
              { name },
              {
                onSuccess: (pos) => {
                  setAdding(false);
                  setCreated({ id: pos.id, token: pos.token });
                },
              },
            )
          }
        />
      )}
      {created && (
        <TokenDialog
          token={created.token}
          onClose={() => void navigate(paths.settingsPos(created.id))}
        />
      )}
    </PageContainer>
  );
};
