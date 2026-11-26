import {
  BanknoteIcon,
  PackageIcon,
  ReceiptTextIcon,
  SmartphoneIcon,
  TrendingUpIcon,
  WalletIcon,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useConfig } from '@/hooks/useConfig';
import { formatMoney, formatNum } from '@/lib/money';
import type { ReportPart } from '@/lib/types';
import { cn } from '@/lib/utils';
import { ReportProductsTable } from './ReportProductsTable';
import { reportTotals } from './reportTotals';

const PAYMENT_ICONS: Record<string, LucideIcon> = { cash: BanknoteIcon, mobile: SmartphoneIcon };

const percent = (part: number, whole: number) => (whole ? Math.min((part / whole) * 100, 100) : 0);

const initials = (text: string) =>
  text
    .replace(/@.*/, '')
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join('') || '?';

const StatCard = ({
  icon: Icon,
  label,
  value,
  hint,
  primary,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  hint?: string;
  primary?: boolean;
}) => (
  <div className="flex items-start justify-between gap-2 rounded-lg border bg-background p-4">
    <div className="min-w-0">
      <div className="truncate font-mono text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </div>
      <div
        className={cn(
          'mt-1.5 truncate text-base font-semibold tabular-nums',
          primary && 'text-primary',
        )}
      >
        {value}
      </div>
      {Boolean(hint) && <div className="mt-0.5 truncate text-xs text-muted-foreground">{hint}</div>}
    </div>
    <div
      className={cn(
        'flex size-8 flex-none items-center justify-center rounded-md bg-muted text-muted-foreground',
        primary && 'bg-primary/10 text-primary',
      )}
    >
      <Icon className="size-4" aria-hidden />
    </div>
  </div>
);

const Block = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="min-w-0">
    <h3 className="mb-2 text-sm font-semibold">{title}</h3>
    <div className="divide-y overflow-hidden rounded-lg border">{children}</div>
  </section>
);

/** A row with its share of the whole as a bar under it. */
const BarRow = ({
  rank,
  lead,
  label,
  value,
  meta,
  share,
}: {
  rank?: number;
  lead: ReactNode;
  label: string;
  value: string;
  meta: string;
  share: number;
}) => (
  <div className="flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-muted/50">
    {rank !== undefined && (
      <span className="w-4 flex-none text-right text-xs tabular-nums text-muted-foreground">
        {rank}
      </span>
    )}
    <div className="flex-none">{lead}</div>
    <div className="min-w-0 flex-1">
      <div className="flex items-baseline justify-between gap-3">
        <span className="truncate text-[13px] font-medium">{label}</span>
        <span className="flex-none text-[13px] font-semibold tabular-nums">{value}</span>
      </div>
      <div className="mt-1.5 flex items-center gap-3">
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-primary" style={{ width: `${share}%` }} />
        </div>
        <span className="flex-none text-[11px] tabular-nums text-muted-foreground">{meta}</span>
      </div>
    </div>
  </div>
);

const NoOrders = () => (
  <div className="flex flex-col items-center rounded-lg border px-6 py-16 text-center">
    <ReceiptTextIcon className="mb-4 size-10 text-muted-foreground/60" strokeWidth={1.5} />
    <h3 className="text-sm font-semibold">Захиалга олдсонгүй</h3>
    <p className="mt-1 text-xs text-muted-foreground">
      Сонгосон хугацаанд гүйлгээ хийгдээгүй байна
    </p>
  </div>
);

type Totals = ReturnType<typeof reportTotals>;

const Breakdown = ({ totals, money }: { totals: Totals; money: (amount: number) => string }) => {
  const top = totals.cashiers[0]?.amount ?? 0;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Block title="Төлбөрийн хэлбэр">
        {totals.payments.map(({ type, label, amount }) => {
          const Icon = PAYMENT_ICONS[type] ?? WalletIcon;

          return (
            <BarRow
              key={type}
              lead={
                <div className="flex size-6 items-center justify-center rounded-md bg-muted text-muted-foreground">
                  <Icon className="size-3.5" aria-hidden />
                </div>
              }
              label={label}
              value={money(amount)}
              meta={`${percent(amount, totals.total).toFixed(0)}%`}
              share={percent(amount, totals.total)}
            />
          );
        })}
      </Block>
      <Block title="Ажилчдаар">
        {totals.cashiers.map(({ id, name, amount, count }, index) => (
          <BarRow
            key={id}
            rank={index + 1}
            lead={
              <div className="flex size-6 items-center justify-center rounded-full bg-muted text-[10px] font-semibold text-muted-foreground">
                {initials(name)}
              </div>
            }
            label={name}
            value={money(amount)}
            meta={`${formatNum(count)} баримт`}
            share={percent(amount, top)}
          />
        ))}
      </Block>
    </div>
  );
};

/** The report at a glance: the totals, payments and cashiers, and the products sold. */
export const ReportSummary = ({ report }: { report: ReportPart[] }) => {
  const { config, currency } = useConfig();
  const money = (amount: number) => formatMoney(amount, currency);

  if (!report.length) return <NoOrders />;

  const totals = reportTotals(config, report);
  const topPayment = totals.payments[0];

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          icon={TrendingUpIcon}
          label="Нийт борлуулалт"
          value={money(totals.total)}
          hint={`${totals.cashiers.length} ажилтан`}
          primary
        />
        <StatCard icon={ReceiptTextIcon} label="Баримтын тоо" value={formatNum(totals.count)} />
        <StatCard
          icon={WalletIcon}
          label="Дундаж баримт"
          value={money(totals.count ? Math.round(totals.total / totals.count) : 0)}
          hint={
            topPayment
              ? `${topPayment.label} · ${percent(topPayment.amount, totals.total).toFixed(0)}%`
              : ''
          }
        />
        <StatCard
          icon={PackageIcon}
          label="Борлуулсан бараа"
          value={`${formatNum(totals.productCount)} ш`}
          hint={`${totals.products.length} төрөл`}
        />
      </div>
      <Breakdown totals={totals} money={money} />
      <section>
        <div className="mb-2 flex items-baseline justify-between">
          <h3 className="text-sm font-semibold">Борлуулсан бараа</h3>
          <span className="text-xs text-muted-foreground">
            {totals.products.length} бичлэг олдлоо
          </span>
        </div>
        <ReportProductsTable products={totals.products} />
      </section>
    </div>
  );
};
