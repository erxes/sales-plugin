import { IconBuildingStore, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { SettingsPage } from '~/components/SettingsPage.tsx';
import { paths } from '~/layout/paths.ts';
import { useMe } from '~/lib/me.ts';
import { useRemoveHandlers } from '~/lib/mutations.ts';
import type { PosDetail } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { PosForm } from './PosForm.tsx';

/** Deletes the POS, asking first; one that took orders stays. */
const DeletePos = ({ pos }: { pos: PosDetail }) => {
  const { t } = useTranslation('sales');
  const navigate = useNavigate();
  const { confirm } = useConfirm();

  const remove = useMutation(
    orpc.pos.remove.mutationOptions(
      useRemoveHandlers([orpc.pos.key()], () => void navigate(paths.settingsPosList)),
    ),
  );

  return (
    <Button
      variant="ghost"
      tone="destructive"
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
  );
};

/**
 * `/sales/settings/pos/:posId`: one POS as one settings page in tabs. Its settings,
 * payments, menu and tables are tabs of one form with one Save (they are one thing
 * to a member setting up a till); its pricing plans and sign-in act at once, so
 * they are tabs apart, and Delete is in the header.
 */
export const PosPage = () => {
  const { t } = useTranslation('sales');
  const { posId = '' } = useParams();
  const canChange = useMe().can('pos.manage');
  const pos = useQuery(orpc.pos.get.queryOptions({ input: { id: posId } }));

  return (
    <SettingsPage
      parent={{
        label: t('point-of-sale', 'Point of sale'),
        to: paths.settingsPosList,
        icon: IconBuildingStore,
      }}
      title={pos.data?.name ?? t('pos', 'POS')}
      actions={pos.data && canChange && <DeletePos pos={pos.data} />}
      query={pos}
      tabbed
    >
      {/* Not keyed by updatedAt: a new token changes it, and must not drop unsaved edits. */}
      {pos.data && <PosForm pos={pos.data} />}
    </SettingsPage>
  );
};
