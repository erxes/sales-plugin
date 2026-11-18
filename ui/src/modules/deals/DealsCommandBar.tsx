import { IconArchive } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, CommandBar, RecordTable, Separator, useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { Deal } from '~/lib/types.ts';
import { client, orpc } from '~/orpc.ts';

/** Actions on the selected deals, at the bottom of the screen, as core's lists have them. */
export const DealsCommandBar = ({ rows }: { rows: Deal[] }) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const { confirm } = useConfirm();
  const { table } = RecordTable.useRecordTable();
  const selection = RecordTable.useRecordTableState((state) => state.rowSelection);
  const selected = rows.filter((row) => selection[row.id]);
  const handlers = useMutationHandlers([orpc.deals.key()], () => table.setRowSelection({}));

  const archive = useMutation({
    mutationFn: (ids: string[]) => Promise.all(ids.map((id) => client.deals.archive({ id }))),
    ...handlers,
  });

  const archiveSelected = () =>
    void confirm({
      message: t('confirm-archive-selected', 'Archive {{count}} deals?', {
        defaultValue_one: 'Archive {{count}} deal?',
        count: selected.length,
      }),
    }).then(() => archive.mutate(selected.map((deal) => deal.id)));

  return (
    <CommandBar open={selected.length > 0}>
      <CommandBar.Bar>
        <CommandBar.Value>
          {t('selected-count', '{{count}} selected', { count: selected.length })}
        </CommandBar.Value>
        {me.can('deal.archive') && (
          <>
            <Separator.Inline />
            <Button variant="secondary" disabled={archive.isPending} onClick={archiveSelected}>
              <IconArchive />
              {t('archive', 'Archive')}
            </Button>
          </>
        )}
      </CommandBar.Bar>
    </CommandBar>
  );
};
