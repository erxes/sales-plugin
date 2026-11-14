import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { MembersPicker } from '../../components/pickers.tsx';
import { orpc } from '../../orpc.ts';
import { DateRangeFilter } from '../../components/DateRangeFilter.tsx';
import { PosHeader } from '../PosHeader.tsx';
import { CoverSheet } from './CoverSheet.tsx';
import { CoversTable } from './CoversTable.tsx';
import { useCoverFilters } from './useCoverFilters.ts';

/** `/sales/pos/:posId/covers`: the cash-ups a POS sent, by shift end and cashier. */
export const CoversPage = () => {
  const { t } = useTranslation('sales');
  const { posId = '' } = useParams();
  const state = useCoverFilters();
  const { params, set } = state;
  const pos = useQuery(orpc.pos.get.queryOptions({ input: { id: posId } }));
  const cashier = params.get('cashier');

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PosHeader posId={posId} name={pos.data?.name} />
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
        <DateRangeFilter
          from={params.get('from')}
          to={params.get('to')}
          placeholder={t('any-day', 'Any day')}
          onChange={(from, to) => set({ from, to })}
        />
        <MembersPicker
          variant="outline"
          className="w-auto"
          label={t('cashier', 'Cashier')}
          empty={t('any-cashier', 'Any cashier')}
          value={cashier ? [cashier] : []}
          onChange={(ids) => set({ cashier: ids.at(-1) ?? null })}
        />
      </div>
      <CoversTable posId={posId} filters={state.filters} onOpen={(cover) => set({ cover })} />
      {state.openCoverId && (
        <CoverSheet
          key={state.openCoverId}
          id={state.openCoverId}
          paymentTypes={pos.data?.paymentTypes ?? []}
          onClose={() => set({ cover: null })}
        />
      )}
    </div>
  );
};
