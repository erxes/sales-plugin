import { skipToken, useQuery } from '@tanstack/react-query';
import { FileBarChart2Icon, ReceiptTextIcon, ShieldXIcon, type LucideIcon } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { useConfig } from '@/hooks/useConfig';
import { orpc } from '@/lib/orpc';
import type { ReportPart } from '@/lib/types';
import { HeaderLayout, HeaderTitle } from '@/modules/header/HeaderLayout';
import { useReportRequest } from './reportFilter';
import { ReportFilters } from './ReportFilters';
import { ReportReceipt } from './ReportReceipt';
import { ReportSummary } from './ReportSummary';

const Notice = ({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text: string }) => (
  <div
    role="status"
    className="flex h-full min-h-64 flex-auto flex-col items-center justify-center px-6 py-20 text-center"
  >
    <div className="mb-4 flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
      <Icon className="size-5" aria-hidden />
    </div>
    <h3 className="text-sm font-medium">{title}</h3>
    <p className="mt-1 max-w-sm text-[13px] text-muted-foreground">{text}</p>
  </div>
);

const ReportSkeleton = () => (
  <div
    role="status"
    aria-label="Тайлан бэлдэж байна"
    className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-6 py-6"
  >
    <Skeleton className="h-6 w-24" />
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: 4 }, (_, index) => (
        <Skeleton key={index} className="h-24 rounded-lg" />
      ))}
    </div>
    <div className="grid gap-6 lg:grid-cols-2">
      <Skeleton className="h-40 rounded-lg" />
      <Skeleton className="h-40 rounded-lg" />
    </div>
    <Skeleton className="h-56 rounded-lg" />
  </div>
);

/** The receipt to print, beside the summary on wide screens and under it on narrow ones. */
const ReceiptAside = ({ report, from, to }: { report: ReportPart[]; from: Date; to: Date }) => (
  <aside className="flex flex-none flex-col border-t bg-sidebar xl:w-[22rem] xl:overflow-y-auto xl:border-l xl:border-t-0 print:block print:border-0 print:bg-transparent">
    <div className="flex h-10 flex-none items-center gap-2 border-b px-3 text-[13px] font-medium print:hidden">
      <ReceiptTextIcon className="size-4 text-muted-foreground" aria-hidden />
      Хэвлэх баримт
    </div>
    <div className="flex justify-center p-3 print:block print:p-0">
      <ReportReceipt report={report} from={from} to={to} />
    </div>
  </aside>
);

/** The report the filters ask for: its summary, and the receipt to print beside it. */
const Report = () => {
  const request = useReportRequest();

  const report = useQuery(
    orpc.report.daily.queryOptions({
      input:
        request.error === undefined
          ? {
              userIds: request.userIds,
              dateType: request.dateType,
              from: request.from,
              to: request.to,
            }
          : skipToken,
    }),
  );

  const main = () => {
    if (request.error !== undefined)
      return (
        <Notice icon={FileBarChart2Icon} title="Тайлан гаргах боломжгүй" text={request.error} />
      );

    if (report.error)
      return (
        <Notice
          icon={FileBarChart2Icon}
          title="Тайлан ачаалагдсангүй"
          text={`${report.error.message}. Шүүлтүүрээ өөрчлөх эсвэл «Шинэчлэх» дарж дахин оролдоно уу.`}
        />
      );

    if (!report.data) return <ReportSkeleton />;

    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-6 py-6">
        <h2 className="text-base font-semibold">Тойм</h2>
        <ReportSummary report={report.data} />
      </div>
    );
  };

  return (
    <div className="flex min-h-0 w-full flex-auto flex-col overflow-hidden bg-background print:block print:w-[72mm] print:overflow-visible">
      <ReportFilters loading={report.isFetching} onRefresh={() => void report.refetch()} />
      <div className="flex min-h-0 min-w-0 flex-auto flex-col overflow-y-auto xl:flex-row xl:overflow-hidden print:block print:overflow-visible">
        <main className="flex min-w-0 flex-auto flex-col xl:overflow-y-auto print:hidden">
          {main()}
        </main>
        {request.error === undefined && report.data && (
          <ReceiptAside report={report.data} from={request.from} to={request.to} />
        )}
      </div>
    </div>
  );
};

/** The daily report, for admins and the cashiers the POS lets see it. */
export const ReportPage = () => {
  const { config, isAdmin } = useConfig();
  const allowed = isAdmin || Boolean(config.pos.permissionConfig.cashiers?.seeReport);

  return (
    <>
      <HeaderLayout>
        <HeaderTitle href="/report" Icon={FileBarChart2Icon}>
          Тайлан
        </HeaderTitle>
      </HeaderLayout>
      {allowed ? (
        <Report />
      ) : (
        <Notice
          icon={ShieldXIcon}
          title="Хандах эрхгүй"
          text="Тайлан харах эрхийг админаас авна уу."
        />
      )}
    </>
  );
};
