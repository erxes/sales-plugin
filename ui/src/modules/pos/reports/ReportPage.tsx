import { memberQueries } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { ListFilter, PageContainer, useListFilterParams, ViewBar } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { orpc } from '~/orpc.ts';
import { useOrderFields } from '@/pos/orderFields.ts';
import { PosHeader } from '@/pos/PosHeader.tsx';
import { POS_ORDER_TYPE } from '@/pos/record/posRecords.ts';

/** The POS a report page shows and the orders' filters from the address. */
export const useReportInput = () => {
  const { posId = '' } = useParams();
  const filters = useListFilterParams();

  return { posId, filters, filtered: Boolean(filters.filter || filters.search) };
};

/**
 * A POS report: the POS header, the orders' filter bar (the report narrows the
 * same orders the orders page lists), then the report's table.
 */
export const ReportPage = ({
  page,
  list,
  totalCount,
  display,
  children,
}: {
  page: string;
  /** The filter bar's id, one per report. */
  list: string;
  totalCount?: number;
  /** The Display menu, for a report shown more than one way. */
  display?: ReactNode;
  children: ReactNode;
}) => {
  const { t } = useTranslation('sales');
  const { posId } = useReportInput();
  const pos = useQuery(orpc.pos.get.queryOptions({ input: { id: posId } }));

  return (
    <PageContainer>
      <PosHeader posId={posId} name={pos.data?.name} page={page} />
      <ViewBar recordType={POS_ORDER_TYPE} allLabel={t('all-orders', 'All orders')}>
        <ListFilter
          id={list}
          recordType={POS_ORDER_TYPE}
          fields={useOrderFields()}
          members={memberQueries}
          totalCount={totalCount}
        >
          {display}
        </ListFilter>
      </ViewBar>
      {children}
    </PageContainer>
  );
};
