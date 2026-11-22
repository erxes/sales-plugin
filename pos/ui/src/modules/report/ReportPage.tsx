import { useQuery } from '@tanstack/react-query';
import { FileBarChart2Icon, ShieldXIcon } from 'lucide-react';
import { useAtomValue } from 'jotai';
import { useState } from 'react';
import { Link } from 'react-router';
import { useConfig } from '@/hooks/useConfig';
import { orpc } from '@/lib/orpc';
import { HeaderLayout } from '@/modules/header/HeaderLayout';
import { currentUserAtom } from '@/store/config.store';
import { type ReportFilter, ReportForm } from './ReportForm';
import { ReportReceipt } from './ReportReceipt';

const Denied = () => (
  <div className="flex flex-auto items-center justify-center shadow-inner bg-neutral-50">
    <div className="flex items-center flex-col shadow-xl py-12 px-20 rounded-lg bg-white">
      <ShieldXIcon className="h-16 w-16 text-neutral-600" strokeWidth={1.2} />
      <p className="mt-4">Permission denied</p>
    </div>
  </div>
);

/** The daily report: the filter on the left, the printable report beside it. */
export const ReportPage = () => {
  const { config } = useConfig();
  const user = useAtomValue(currentUserAtom);
  const [filter, setFilter] = useState<ReportFilter | null>(null);

  const allowed =
    Boolean(user?.isAdmin) || Boolean(config.pos.permissionConfig.cashiers?.seeReport);

  const report = useQuery({
    ...orpc.report.daily.queryOptions({ input: filter ?? { from: new Date(), to: new Date() } }),
    enabled: allowed && filter !== null,
  });

  return (
    <>
      <HeaderLayout>
        <Link to="/report" className="inline-flex items-end text-sm font-semibold">
          <FileBarChart2Icon className="mr-1" />
          Тайлан
        </Link>
      </HeaderLayout>
      {allowed ? (
        <div className="md:flex flex-auto w-full px-5 py-4 print:w-[72mm] print:px-0 print:py-0 print:overflow-visible overflow-hidden print:block">
          <ReportForm onFilter={setFilter} loading={report.isFetching} />
          {filter && report.data && (
            <ReportReceipt report={report.data} from={filter.from} to={filter.to} />
          )}
        </div>
      ) : (
        <Denied />
      )}
    </>
  );
};
