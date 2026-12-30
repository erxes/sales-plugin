import { IconPlaylistAdd, IconPlus, IconTrash } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import {
  Button,
  Combobox,
  CommandBar,
  Kbd,
  Popover,
  RecordTable,
  type RecordTableColumnDef,
  Separator,
  useConfirm,
  usePageHotkey,
} from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMe } from '~/lib/me.ts';
import { useProducts } from '~/lib/people.ts';
import type { DealDetail, DealLine } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { useLineColumns } from './lineColumns.tsx';
import { LineList, useNarrow } from './LineList.tsx';
import type { LineActions } from './LineMenu.tsx';
import { LinesFooter } from './LinesFooter.tsx';
import { LinesSheet } from './LinesSheet.tsx';
import { LinesToolbar } from './LinesToolbar.tsx';
import { PayArea } from './PayArea.tsx';
import { ProductChooser } from './ProductChooser.tsx';
import { ProductSearch } from './ProductSearch.tsx';
import { filterLines, NO_FILTERS, repeatedOf, useLineActions } from './useLineActions.ts';

/** "+ Add product or service…" under the lines: one product from a search; P opens it. */
const AddLine = ({ dealId, onPick }: { dealId: string; onPick: (productId: string) => void }) => {
  const { t } = useTranslation('sales');
  const [open, setOpen] = useState(false);

  usePageHotkey('p', () => setOpen(true));

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        render={<Button variant="dashed" tone="muted" className="flex-1 justify-start" />}
      >
        <IconPlus />
        {t('add-product-service', 'Add product or service…')}
        <Kbd className="ml-auto">P</Kbd>
      </Popover.Trigger>
      <Combobox.Content
        className="w-96"
        aria-label={t('add-product-service', 'Add product or service…')}
      >
        <ProductSearch
          dealId={dealId}
          onPick={(productId) => {
            onPick(productId);
            setOpen(false);
          }}
        />
      </Combobox.Content>
    </Popover>
  );
};

/** The row under the lines: one product from a search, or many from the chooser beside it. */
const AddLines = ({
  dealId,
  adding,
  onAdd,
}: {
  dealId: string;
  adding: boolean;
  onAdd: (productIds: string[], done?: () => void) => void;
}) => {
  const { t } = useTranslation('sales');
  const [choosing, setChoosing] = useState(false);

  return (
    <div className="mx-4 flex gap-2">
      <AddLine dealId={dealId} onPick={(productId) => onAdd([productId])} />
      <Button variant="dashed" tone="muted" onClick={() => setChoosing(true)}>
        <IconPlaylistAdd />
        {t('add-many', 'Add many')}
      </Button>
      <ProductChooser
        open={choosing}
        onOpenChange={setChoosing}
        dealId={dealId}
        adding={adding}
        onAdd={onAdd}
      />
    </div>
  );
};

/** Removing the selected lines, at the bottom of the screen as core's lists do it. */
const LinesCommandBar = ({
  lines,
  remove,
}: {
  lines: DealLine[];
  remove: LineActions['remove'];
}) => {
  const { t } = useTranslation('sales');
  const { confirm } = useConfirm();
  const { table } = RecordTable.useRecordTable();
  const selection = RecordTable.useRecordTableState((state) => state.rowSelection);
  const selected = lines.filter((line) => selection[line.id] && !line.bonus);

  if (!remove) return null;

  const removeSelected = () => {
    remove(selected);
    table.setRowSelection({});
  };

  return (
    <CommandBar open={selected.length > 0}>
      <CommandBar.Bar>
        <CommandBar.Value>
          {t('selected-count', '{{count}} selected', { count: selected.length })}
        </CommandBar.Value>
        <Separator.Inline />
        <Button
          variant="secondary"
          onClick={() =>
            void confirm({
              message: t('confirm-remove-lines', 'Remove {{count}} lines from the deal?', {
                defaultValue_one: 'Remove {{count}} line from the deal?',
                count: selected.length,
              }),
            }).then(removeSelected)
          }
        >
          <IconTrash />
          {t('remove', 'Remove')}
        </Button>
      </CommandBar.Bar>
    </CommandBar>
  );
};

/**
 * The lines as core's table; selected lines are removed together. In the panel it scrolls within
 * a few rows; in the full-screen sheet (`fill`) it takes the height the totals leave.
 */
const LinesTable = ({
  shown,
  columns,
  disabled,
  fill,
  remove,
}: {
  shown: DealLine[];
  columns: RecordTableColumnDef<DealLine>[];
  disabled: boolean;
  fill: boolean;
  remove: LineActions['remove'];
}) => (
  <RecordTable.Provider
    columns={columns}
    data={shown}
    stickyColumns={['more', 'checkbox', 'type', 'name']}
    // Each view keeps the columns a member picked, hid or moved.
    tableId={fill ? 'sales_deal_lines_all' : 'sales_deal_lines'}
    variant="inset"
    className={fill ? 'mx-4 min-h-0 w-auto flex-1' : 'mx-4 w-auto'}
  >
    <RecordTable.Scroll
      className={fill ? 'h-full' : 'h-auto'}
      viewportClassName={fill ? undefined : 'max-h-96'}
    >
      <RecordTable>
        <RecordTable.Header />
        <RecordTable.Body>
          <RecordTable.RowList />
        </RecordTable.Body>
      </RecordTable>
    </RecordTable.Scroll>
    {!disabled && <LinesCommandBar lines={shown} remove={remove} />}
  </RecordTable.Provider>
);

/**
 * The deal's products and services: a table edited in place (a list in a narrow panel), searched
 * by name or code and filtered; a product is added from the row under it; the totals bar and the
 * pay area sit below. "All columns" moves the whole tab into a full-screen sheet with every column.
 */
export const DealLines = ({ deal, disabled }: { deal: DealDetail; disabled: boolean }) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const { ref, narrow } = useNarrow();
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState(NO_FILTERS);
  const [all, setAll] = useState(false);
  const [paying, setPaying] = useState(false);
  const pipeline = useQuery(orpc.pipelines.get.queryOptions({ input: { id: deal.pipelineId } }));
  const products = useProducts(deal.lines.map((line) => line.productId));
  const lines = useLineActions(deal, products);
  const shown = filterLines(deal.lines, products, search, filters);
  const repeated = repeatedOf(deal.lines);
  const canChangePrices = me.can('deal.change_prices');

  const columns = useLineColumns({
    all,
    disabled,
    canChangePrices,
    products,
    repeated,
    actions: lines.actions,
    change: lines.change,
    changeCurrency: lines.changeCurrency,
  });

  const tab = (
    <div ref={ref} className={all ? 'flex min-h-0 flex-1 flex-col gap-3' : 'flex flex-col gap-3'}>
      <LinesToolbar
        count={deal.lines.length}
        search={search}
        onSearch={setSearch}
        filters={filters}
        onFilters={setFilters}
        all={all}
        onAll={setAll}
      />
      {narrow && !all ? (
        shown.length > 0 && (
          <LineList
            lines={shown}
            products={products}
            repeated={repeated}
            disabled={disabled}
            canChangePrices={canChangePrices}
            actions={lines.actions}
            change={lines.change}
          />
        )
      ) : (
        <LinesTable
          shown={shown}
          columns={columns}
          disabled={disabled}
          fill={all}
          remove={lines.actions.remove}
        />
      )}
      {shown.length === 0 && (
        <p className="px-4 py-6 text-center text-sm text-muted-foreground">
          {deal.lines.length
            ? t('no-matches', 'No matches')
            : t('no-deal-products', 'No products on this deal yet.')}
        </p>
      )}
      {!disabled && <AddLines dealId={deal.id} adding={lines.adding} onAdd={lines.add} />}
      <LinesFooter deal={deal} disabled={disabled} paying={paying} onPaying={setPaying} />
      {paying && pipeline.data && (
        <PayArea deal={deal} types={pipeline.data.paymentTypes} onClose={() => setPaying(false)} />
      )}
    </div>
  );

  return all ? (
    <LinesSheet dealName={deal.name} onClose={() => setAll(false)}>
      {tab}
    </LinesSheet>
  ) : (
    tab
  );
};
