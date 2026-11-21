import { IconCopy, IconReplace, IconTrash } from '@tabler/icons-react';
import { Combobox, Command, Popover, RecordTable, useConfirm } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DealLine } from '~/lib/types.ts';
import { ProductSearch } from './ProductSearch.tsx';

/** What the row menu does to its line. */
export interface LineActions {
  changeProduct: (line: DealLine, productId: string) => void;
  duplicate: (line: DealLine) => void;
  /** Absent: the member may not remove products. */
  remove?: (lines: DealLine[]) => void;
}

/**
 * A line's menu, as core's rows have it. "Change product" turns the menu into a product search,
 * so the old sheet for swapping a line's product is the same popover.
 */
export const LineMenu = ({ line, actions }: { line: DealLine; actions: LineActions }) => {
  const { t } = useTranslation('sales');
  const { confirm } = useConfirm();
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const { remove } = actions;

  const run = (action: () => void) => {
    setOpen(false);
    action();
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setPicking(false);
      }}
    >
      <Popover.Trigger
        render={
          <RecordTable.MoreButton
            className="h-full w-full"
            aria-label={t('row-actions', '{{name}} actions', { name: line.name })}
          />
        }
      />
      <Combobox.Content
        className={picking ? 'w-80' : undefined}
        aria-label={t('row-actions', '{{name}} actions', { name: line.name })}
      >
        {picking ? (
          <ProductSearch
            dealId={line.dealId}
            onPick={(productId) => run(() => actions.changeProduct(line, productId))}
          />
        ) : (
          <Command shouldFilter={false}>
            <Command.List>
              <Command.Item value="product" onSelect={() => setPicking(true)}>
                <IconReplace /> {t('change-product', 'Change product')}
              </Command.Item>
              <Command.Item value="duplicate" onSelect={() => run(() => actions.duplicate(line))}>
                <IconCopy /> {t('duplicate', 'Duplicate')}
              </Command.Item>
              {remove && (
                <Command.Item
                  value="remove"
                  onSelect={() =>
                    run(
                      () =>
                        void confirm({
                          message: t('confirm-remove-line', 'Remove {{name}} from the deal?', {
                            name: line.name,
                          }),
                        }).then(() => remove([line])),
                    )
                  }
                >
                  <IconTrash /> {t('remove', 'Remove')}
                </Command.Item>
              )}
            </Command.List>
          </Command>
        )}
      </Combobox.Content>
    </Popover>
  );
};
