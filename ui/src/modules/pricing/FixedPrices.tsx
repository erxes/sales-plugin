import { IconFileImport } from '@tabler/icons-react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { Badge, Button, fromAmountInput, Input, toast, useMoney } from 'erxes-ui';
import { type ReactNode, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { ErrorState, Loading } from '~/components/States.tsx';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { useOrgCurrency } from '~/lib/people.ts';
import type { FixedPriceLine } from '~/lib/types.ts';
import { client, orpc } from '~/orpc.ts';
import { MoneyInput } from './fields.tsx';
import { parseFixedCsv } from './fixedCsv.ts';

const PAGE = 50;

/** One product: core's price, the fixed price typed, and where it stands. */
const PriceRow = ({
  line,
  price,
  onPrice,
  canChange,
  onRemove,
}: {
  line: FixedPriceLine;
  price: number;
  onPrice: (price: number) => void;
  canChange: boolean;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('sales');
  const money = useMoney();
  const currency = useOrgCurrency() ?? 'MNT';

  const status = {
    saved: t('fixed-saved', 'Saved'),
    new: t('fixed-new', 'New'),
    stale: t('fixed-stale', 'Off the plan'),
  };

  return (
    <div className="flex items-center gap-2 py-1 text-sm">
      <span className="min-w-0 flex-1 truncate">
        {line.code && <span className="text-muted-foreground">{line.code} </span>}
        {line.productName}
      </span>
      <span className="w-28 text-right tabular-nums text-muted-foreground">
        {money(line.unitPrice, currency)}
      </span>
      <MoneyInput label={line.productName} className="h-8 w-36" value={price} onChange={onPrice} />
      <span className="flex w-24 justify-end">
        {line.status === 'stale' && canChange ? (
          <Button type="button" size="sm" variant="ghost" onClick={onRemove}>
            {t('remove', 'Remove')}
          </Button>
        ) : (
          <Badge variant={line.status === 'saved' ? 'success' : 'secondary'}>
            {status[line.status]}
          </Badge>
        )}
      </span>
    </div>
  );
};

/** Reads a CSV of product codes and prices and saves them on the plan. */
const ImportButton = ({ planId }: { planId: string }) => {
  const { t } = useTranslation('sales');
  const currency = useOrgCurrency() ?? 'MNT';
  const file = useRef<HTMLInputElement>(null);

  const importCsv = useMutation({
    ...useMutationHandlers([orpc.pricingFixedValues.key()]),
    mutationFn: async (picked: File) =>
      client.pricingFixedValues.import({
        planId,
        rows: parseFixedCsv(await picked.text()).map((row) => ({
          code: row.code,
          newPrice: fromAmountInput(String(row.newPrice), currency),
        })),
      }),
    onSuccess: (result) =>
      toast({
        variant: result.notFound.length ? 'destructive' : 'default',
        title: t('fixed-imported', 'Imported {{count}} prices', { count: result.count }),
        description: result.notFound.length
          ? t('codes-not-found', 'No product has these codes: {{codes}}', {
              codes: result.notFound.join(', '),
            })
          : undefined,
      }),
  });

  return (
    <>
      <input
        ref={file}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        aria-label={t('import-csv', 'Import CSV')}
        onChange={(event) => {
          const picked = event.target.files?.[0];

          event.target.value = '';

          if (picked) importCsv.mutate(picked);
        }}
      />
      <Button
        type="button"
        variant="secondary"
        disabled={importCsv.isPending}
        onClick={() => file.current?.click()}
      >
        <IconFileImport />
        {t('import-csv', 'Import CSV')}
      </Button>
    </>
  );
};

/** Where the page is in the list, Previous and Next, and the save button. */
const Pager = ({
  offset,
  shown,
  total,
  onOffset,
  save,
}: {
  offset: number;
  shown: number;
  total: number;
  onOffset: (offset: number) => void;
  save: ReactNode;
}) => {
  const { t } = useTranslation('sales');

  return (
    <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
      <span>
        {t('range-of', '{{from}}–{{to}} of {{total}}', {
          from: total ? offset + 1 : 0,
          to: offset + shown,
          total,
        })}
      </span>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="ghost"
          disabled={offset === 0}
          onClick={() => onOffset(Math.max(0, offset - PAGE))}
        >
          {t('previous', 'Previous')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={offset + PAGE >= total}
          onClick={() => onOffset(offset + PAGE)}
        >
          {t('next', 'Next')}
        </Button>
        {save}
      </div>
    </div>
  );
};

/** A fixed plan's prices, product by product: typed here or imported from a CSV of codes and prices. */
export const FixedPrices = ({ planId, canChange }: { planId: string; canChange: boolean }) => {
  const { t } = useTranslation('sales');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [typed, setTyped] = useState(new Map<string, number>());

  const page = useQuery({
    ...orpc.pricingFixedValues.page.queryOptions({
      input: { planId, search: search || undefined, offset, limit: PAGE },
    }),
    placeholderData: keepPreviousData,
  });

  const handlers = useMutationHandlers([orpc.pricingFixedValues.key()], () => setTyped(new Map()));
  const save = useMutation(orpc.pricingFixedValues.save.mutationOptions(handlers));
  const remove = useMutation(orpc.pricingFixedValues.remove.mutationOptions(handlers));
  const items = page.data?.items ?? [];
  const total = page.data?.totalCount ?? 0;

  return (
    <SettingsSection
      title={t('fixed-prices', 'Fixed prices')}
      description={t('fixed-prices-hint', "The price each of the plan's products sells at.")}
      action={canChange && <ImportButton planId={planId} />}
    >
      <Input
        aria-label={t('search', 'Search')}
        placeholder={t('search', 'Search')}
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
          setOffset(0);
        }}
      />
      {page.isPending && <Loading />}
      {page.error && <ErrorState error={page.error} retry={() => void page.refetch()} />}
      <div className="flex flex-col divide-y">
        {items.map((line) => (
          <PriceRow
            key={line.productId}
            line={line}
            canChange={canChange}
            price={typed.get(line.productId) ?? line.newPrice}
            onPrice={(price) => setTyped(new Map(typed).set(line.productId, price))}
            onRemove={() => line.id && remove.mutate({ id: line.id })}
          />
        ))}
      </div>
      <Pager
        offset={offset}
        shown={items.length}
        total={total}
        onOffset={setOffset}
        save={
          canChange && (
            <Button
              type="button"
              disabled={!typed.size || save.isPending}
              onClick={() =>
                save.mutate({
                  planId,
                  values: [...typed].map(([productId, newPrice]) => ({ productId, newPrice })),
                })
              }
            >
              {t('save-prices', 'Save prices')}
            </Button>
          )
        }
      />
    </SettingsSection>
  );
};
