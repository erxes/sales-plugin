import { PrinterIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { useConfig } from '@/hooks/useConfig';
import { formatDate } from '@/lib/dates';
import { formatNum, toMajor } from '@/lib/money';
import type { ReportPart } from '@/lib/types';
import { cn } from '@/lib/utils';
import { paymentLabel } from '@/modules/payment/labels';
import { cashierName, categoryName, productLabel } from './reportTotals';

type Category = ReportPart['categories'][number];

type Product = Category['products'][number];

/** Minor units as the receipt prints them: `8,500`. */
const useMoney = () => {
  const { currency } = useConfig();

  return (amount: number) => formatNum(toMajor(amount, currency));
};

const Row = ({
  label,
  value,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  className?: string;
}) => (
  <div className={cn('report-print__row', className)}>
    <span>{label}</span>
    <span className="report-print__value">{value}</span>
  </div>
);

const Divider = () => <div className="report-print__divider" />;

const Payments = ({ amounts }: { amounts: ReportPart['amounts'] }) => {
  const { config } = useConfig();
  const money = useMoney();

  return (
    <section className="report-print__section">
      <div className="report-print__section-title">Төлбөр</div>
      <Row label="Бэлнээр" value={money(amounts.cashAmount)} />
      <Row label="Цахимаар" value={money(amounts.mobileAmount)} />
      {amounts.byType.map(({ type, amount }) => (
        <Row key={type} label={paymentLabel(config, type)} value={money(amount)} />
      ))}
      <Row
        label="Нийт дүн"
        value={money(amounts.totalAmount)}
        className="report-print__row--total"
      />
      <Row label="Баримтын тоо" value={formatNum(amounts.count)} />
    </section>
  );
};

/** A product's line: its total, and its price times count unless it is the service charge. */
const ProductLine = ({ product }: { product: Product }) => {
  const { config } = useConfig();
  const money = useMoney();
  const serviceCharge = product.productId === config.pos.serviceChargeProductId;

  return (
    <div className="report-print__product">
      <Row label={productLabel(product)} value={money(product.totalAmount)} />
      {!serviceCharge && (
        <div className="report-print__muted">
          {money(product.unitPrice)} × {formatNum(product.count)}
        </div>
      )}
    </div>
  );
};

/** A product group: how many were sold, each product, and what the group took. */
const CategorySection = ({ category }: { category: Category }) => {
  const money = useMoney();
  const count = category.products.reduce((sum, product) => sum + product.count, 0);
  const total = category.products.reduce((sum, product) => sum + product.totalAmount, 0);

  return (
    <section className="report-print__category">
      <Row
        label={categoryName(category.name) || 'Бусад'}
        value={`${formatNum(count)} ш`}
        className="report-print__category-head"
      />
      {category.products.map((product) => (
        <ProductLine key={product.productId} product={product} />
      ))}
      <Row label="Дүн" value={money(total)} className="report-print__category-total" />
    </section>
  );
};

const CashierPart = ({ part }: { part: ReportPart }) => {
  const { config } = useConfig();

  return (
    <div className="report-print__user">
      <Divider />
      <Row
        label="Ажилтан"
        value={cashierName(config, part.userId)}
        className="report-print__person"
      />
      <Payments amounts={part.amounts} />
      {part.categories.length > 0 && (
        <>
          <Divider />
          <div className="report-print__section-title">Борлуулсан бараа</div>
          {part.categories.map((category) => (
            <CategorySection key={category.categoryId} category={category} />
          ))}
        </>
      )}
    </div>
  );
};

const Signatures = () => (
  <footer className="report-print__signatures">
    {['Хүлээлгэн өгсөн', 'Хүлээн авсан'].map((role) => (
      <div key={role} className="report-print__sign">
        <span>{role}</span>
        <span className="report-print__sign-line" />
      </div>
    ))}
  </footer>
);

/** The report as the till prints it on the receipt printer, with its print button. */
export const ReportReceipt = ({
  report,
  from,
  to,
}: {
  report: ReportPart[];
  from: Date;
  to: Date;
}) => {
  const { config } = useConfig();
  const brand = config.pos.name.trim();

  return (
    <div className="flex w-(--thermal-preview-paper-width) flex-col gap-3 print:block print:w-full">
      <div className="overflow-hidden rounded-lg border bg-white text-[12px] leading-[1.45] text-black shadow-xs print:overflow-visible print:rounded-none print:border-0 print:shadow-none print:[-webkit-print-color-adjust:exact] print:[print-color-adjust:exact]">
        <div className="report-print">
          <header className="report-print__header">
            {Boolean(brand) && <div className="report-print__brand">{brand}</div>}
            <div className="report-print__title">Өдрийн тайлан</div>
          </header>
          <div className="report-print__meta">
            <Row label="Эхлэх" value={formatDate(from)} />
            <Row label="Дуусах" value={formatDate(to)} />
            <Row label="Хэвлэсэн" value={formatDate(new Date())} />
          </div>
          {report.map((part) => (
            <CashierPart key={part.userId} part={part} />
          ))}
          <Divider />
          <Signatures />
        </div>
      </div>
      <Button onClick={() => globalThis.print()} className="h-9 w-full px-3 text-xs print:hidden">
        <PrinterIcon className="mr-1.5 size-4" aria-hidden />
        Хэвлэх
      </Button>
    </div>
  );
};
