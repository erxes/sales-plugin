import type { Client } from '@sales/api';
import { IconBuildingWarehouse, IconSearch } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import {
  Button,
  Input,
  Label,
  PageContainer,
  PageHeader,
  type RecordTableColumnDef,
} from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ProductsPicker } from '~/components/catalogPickers.tsx';
import { column, CursorTable, TextCell } from '~/components/CursorTable.tsx';
import { PageBreadcrumb } from '~/components/PageBreadcrumb.tsx';
import { Picker } from '~/components/Picker.tsx';
import { EmptyState } from '~/components/States.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useMe } from '~/lib/me.ts';
import { useProducts } from '~/lib/people.ts';
import type { Remainder as Counted } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

type Remainder = Counted & { id: string };

type Lookup = Parameters<Client['erkhet']['remainders']>[0];

const useColumns = (productIds: string[]): RecordTableColumnDef<Remainder>[] => {
  const { t } = useTranslation('sales');
  const products = useProducts(productIds);

  return [
    column<Remainder>('name', t('product', 'Product'), FIELD_ICONS.product, 260, (row) => (
      <TextCell>{products.get(row.productId)?.name ?? row.productId}</TextCell>
    )),
    column<Remainder>('code', t('code', 'Code'), FIELD_ICONS.number, 140, (row) => (
      <TextCell>{row.code ?? t('erkhet-no-code', 'No code')}</TextCell>
    )),
    column<Remainder>(
      'remainder',
      t('erkhet-remainder', 'In stock'),
      FIELD_ICONS.amount,
      120,
      (row) => <TextCell align="end">{row.remainder}</TextCell>,
    ),
    column<Remainder>(
      'places',
      t('erkhet-by-place', 'By place'),
      FIELD_ICONS.branch,
      320,
      (row) => (
        <TextCell>
          {row.remainders
            .map((place) => `${place.account}/${place.location}: ${place.remainder}`)
            .join(', ')}
        </TextCell>
      ),
    ),
  ];
};

/**
 * What the member asks about: products, then where to count them, by a POS's
 * Erkhet config or by accounts and locations. A lookup rather than a list, so
 * its fields sit above the table instead of in a filter bar.
 */
const LookupBar = ({ onLookup }: { onLookup: (lookup: Lookup) => void }) => {
  const { t } = useTranslation('sales');
  const [productIds, setProductIds] = useState<string[]>([]);
  const [posId, setPosId] = useState<string | null>(null);
  const [accounts, setAccounts] = useState('');
  const [locations, setLocations] = useState('');

  // Members who see deals or POS but not Erkhet's settings count by account and location.
  const configs = useQuery({
    ...orpc.erkhet.posConfigs.queryOptions(),
    enabled: useMe().sees('erkhet.view'),
  });

  const pos = (configs.data ?? []).map((config) => ({
    value: config.posId,
    label: config.posName,
  }));

  return (
    <form
      className="flex flex-wrap items-end gap-3 border-b p-3"
      onSubmit={(event) => {
        event.preventDefault();
        onLookup({
          productIds,
          posId: posId ?? undefined,
          accounts: posId ? undefined : accounts,
          locations: posId ? undefined : locations,
        });
      }}
    >
      <div className="flex w-72 flex-col gap-1.5">
        <Label>{t('products', 'Products')}</Label>
        <ProductsPicker
          label={t('products', 'Products')}
          empty={t('pick-products', 'Pick products')}
          className="w-full"
          value={productIds}
          onChange={setProductIds}
        />
      </div>
      <div className="flex w-48 flex-col gap-1.5">
        <Label>{t('pos', 'POS')}</Label>
        <Picker
          variant="outline"
          className="w-full"
          label={t('pos', 'POS')}
          none={t('erkhet-by-codes', 'By account and location')}
          loading={configs.isPending}
          options={pos}
          value={posId}
          onChange={setPosId}
        />
      </div>
      {!posId && (
        <>
          <div className="flex w-40 flex-col gap-1.5">
            <Label htmlFor="erkhet-accounts">{t('erkhet-account', 'Stock account')}</Label>
            <Input
              id="erkhet-accounts"
              value={accounts}
              onChange={(event) => setAccounts(event.target.value)}
            />
          </div>
          <div className="flex w-40 flex-col gap-1.5">
            <Label htmlFor="erkhet-locations">{t('erkhet-location', 'Stock location')}</Label>
            <Input
              id="erkhet-locations"
              value={locations}
              onChange={(event) => setLocations(event.target.value)}
            />
          </div>
        </>
      )}
      <Button type="submit" disabled={productIds.length === 0}>
        <IconSearch className="size-4" />
        {t('look-up', 'Look up')}
      </Button>
    </form>
  );
};

/** `/sales/erkhet/remainders`: how many of each product Erkhet counts in stock. */
export const RemaindersPage = () => {
  const { t } = useTranslation('sales');
  const [lookup, setLookup] = useState<Lookup | null>(null);

  const stock = useQuery({
    ...orpc.erkhet.remainders.queryOptions({ input: lookup ?? { productIds: [] } }),
    enabled: Boolean(lookup),
  });

  const rows = (stock.data ?? []).map((row) => ({ ...row, id: row.productId }));

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start variant="flush">
          <PageBreadcrumb
            items={[
              { label: t('erkhet', 'Erkhet'), icon: IconBuildingWarehouse },
              { label: t('erkhet-remainders', 'Stock') },
            ]}
          />
        </PageHeader.Start>
      </PageHeader>
      <LookupBar onLookup={setLookup} />
      <CursorTable
        tableId="sales_erkhet_remainders"
        columns={useColumns(lookup?.productIds ?? [])}
        rows={rows}
        loading={Boolean(lookup) && stock.isPending}
        error={stock.error}
        retry={() => void stock.refetch()}
        filtered={false}
        empty={
          <EmptyState
            icon={<IconBuildingWarehouse />}
            title={t('erkhet-remainders-empty', 'Ask Erkhet what is in stock')}
            description={t(
              'erkhet-remainders-hint',
              'Pick products, then a POS or the accounts and locations to count in.',
            )}
          />
        }
      />
    </PageContainer>
  );
};
