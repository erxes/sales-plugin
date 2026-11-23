import { IconBuildingStore, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { SettingsPage, SettingsSection } from '~/components/SettingsPage.tsx';
import { paths } from '~/layout/paths.ts';
import { useMe } from '~/lib/me.ts';
import { useRemoveHandlers } from '~/lib/mutations.ts';
import type { PosDetail } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { ClientToken } from './ClientToken.tsx';
import { PosPricing } from './PosPricing.tsx';
import { TillPasswords } from './TillPasswords.tsx';
import { PosForm } from './PosForm.tsx';

/** Removing the POS; one that took orders stays. */
const DeleteSection = ({ pos }: { pos: PosDetail }) => {
  const { t } = useTranslation('sales');
  const navigate = useNavigate();
  const { confirm } = useConfirm();

  const remove = useMutation(
    orpc.pos.remove.mutationOptions(
      useRemoveHandlers([orpc.pos.key()], () => void navigate(paths.settingsPosList)),
    ),
  );

  return (
    <SettingsSection
      title={t('delete-pos', 'Delete POS')}
      description={t('delete-pos-hint', 'A POS that took orders stays.')}
    >
      <Button
        type="button"
        variant="destructive"
        disabled={remove.isPending}
        onClick={() =>
          void confirm({
            message: t('remove-pos-confirm', 'Delete {{name}}? A POS that took orders stays.', {
              name: pos.name,
            }),
          }).then(() => remove.mutate({ id: pos.id }))
        }
      >
        <IconTrash />
        {t('delete-pos', 'Delete POS')}
      </Button>
    </SettingsSection>
  );
};

/**
 * `/sales/settings/pos/:posId`: one POS as one settings page. Its settings,
 * payments, menu and tables are cards of one form with one Save (they are
 * one thing to a member setting up a till); the client token and deleting
 * are actions, so they come after the form and act at once.
 */
export const PosPage = () => {
  const { t } = useTranslation('sales');
  const { posId = '' } = useParams();
  const me = useMe();
  const canChange = me.can('pos.manage');
  const pos = useQuery(orpc.pos.get.queryOptions({ input: { id: posId } }));

  return (
    <SettingsPage
      parent={{
        label: t('point-of-sale', 'Point of sale'),
        to: paths.settingsPosList,
        icon: IconBuildingStore,
      }}
      title={pos.data?.name ?? t('pos', 'POS')}
      query={pos}
    >
      {pos.data && (
        <>
          {/* Not keyed by updatedAt: a new token changes it, and must not drop unsaved edits. */}
          <PosForm pos={pos.data} />
          {me.sees('pricing.view') && <PosPricing pos={pos.data} />}
          {canChange && <ClientToken posId={pos.data.id} />}
          {canChange && (
            <TillPasswords userIds={[...new Set([...pos.data.adminIds, ...pos.data.cashierIds])]} />
          )}
          {canChange && <DeleteSection pos={pos.data} />}
        </>
      )}
    </SettingsPage>
  );
};
