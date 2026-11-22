import { format } from 'date-fns';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { useConfig } from '@/hooks/useConfig';
import { formatNum, toMajor } from '@/lib/money';
import type { ReportPart } from '@/lib/types';
import { paymentLabel } from '@/modules/payment/labels';

type Part = ReportPart;

type Product = Part['categories'][number]['products'][number];

const Flex = ({ children }: { children: ReactNode }) => (
  <div className="report-print__row flex items-start justify-between gap-2">{children}</div>
);

/** `Cola / 0.5L` when the code ends in a size the name lacks, as the old report labelled. */
const productLabel = ({ name, code }: Product) => {
  const parts = (code ?? '')
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean);

  const size = parts.length > 1 ? parts.at(-1) : '';

  if (!name.trim()) return code ?? '';

  if (
    !size ||
    new RegExp(`(^|\\W)${size.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|\\W)`, 'i').test(name)
  )
    return name;

  return `${name} / ${size}`;
};

const CashierPart = ({ part, email }: { part: Part; email: string }) => {
  const { config, currency } = useConfig();
  const money = (amount: number) => formatNum(toMajor(amount, currency));
  const { amounts } = part;

  return (
    <div className="block report-print__user">
      <b className="font-semibold flex-v-center">
        <span>{'Хэрэглэгч: '}</span>
        <span>{email}</span>
      </b>
      <div className="pt-3 report-print__section md:pt-0">
        <Flex>
          {'Бэлнээр: '}
          <span className="report-print__value tabular-nums">{money(amounts.cashAmount)}</span>
        </Flex>
        <Flex>
          {'Цахимаар: '}
          <span className="report-print__value tabular-nums">{money(amounts.mobileAmount)}</span>
        </Flex>
        {amounts.byType.map(({ type, amount }) => (
          <Flex key={type}>
            {`${paymentLabel(config, type)}: `}
            <span className="report-print__value tabular-nums">{money(amount)}</span>
          </Flex>
        ))}
        <Flex>
          {'Нийт: '}
          <span className="report-print__value tabular-nums">{money(amounts.totalAmount)}</span>
        </Flex>
        <Flex>
          {'Б.тоо: '}
          <span className="report-print__value tabular-nums">{formatNum(amounts.count)}</span>
        </Flex>
      </div>
      {part.categories.map((category) => (
        <div key={category.categoryId}>
          <div className="report-print__category">
            <b className="font-semibold">
              {'Барааны бүлэг: '} {category.name}
            </b>
          </div>
          <div className="report-print__product-header">
            <span>Барааны нэр</span>
            <span>Үнэ * Тоо = Дүн</span>
          </div>
          {category.products.map((product) => (
            <div className="report-print__product" key={product.productId}>
              <div className="report-print__product-name">{productLabel(product)}</div>
              <div className="report-print__product-amount tabular-nums">
                {product.productId === config.pos.serviceChargeProductId ? (
                  money(product.totalAmount)
                ) : (
                  <>
                    {money(product.unitPrice)} * {formatNum(product.count)} ={' '}
                    {money(product.totalAmount)}
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
};

/** The report as the old client printed it on the receipt printer. */
export const ReportReceipt = ({ report, from, to }: { report: Part[]; from: Date; to: Date }) => {
  const { config } = useConfig();
  const emails = new Map(config.users.map((user) => [user.id, user.email ?? '']));

  return (
    <div className="relative m-2 w-(--thermal-preview-paper-width) overflow-y-auto rounded-lg border bg-card p-2 text-[12px] font-normal leading-[1.45] text-card-foreground shadow-xs print:m-0 print:h-auto print:min-h-0 print:w-full print:max-w-none print:overflow-visible print:rounded-none print:border-0 print:bg-white print:p-0 print:text-black print:shadow-none print:[-webkit-print-color-adjust:exact] print:[print-color-adjust:exact]">
      <div className="flex min-h-[calc(100vh-1rem)] flex-col print:block print:min-h-0">
        <div className="report-print">
          <header className="block pb-2 border-b border-black/15">
            <div className="report-print__title">Өдрийн тайлан</div>
            <p className="report-print__meta">
              Хамаарах:{' '}
              <b className="font-semibold">
                {format(from, 'yyyy.MM.dd HH:mm')} - {format(to, 'yyyy.MM.dd HH:mm')}
              </b>
            </p>
            <p className="report-print__meta">
              Хэвлэсэн: <b className="font-semibold">{format(new Date(), 'yyyy.MM.dd HH:mm')}</b>
            </p>
          </header>
          {report.map((part) => (
            <CashierPart key={part.userId} part={part} email={emails.get(part.userId) ?? ''} />
          ))}
          <footer className="space-y-1 report-print__signature">
            <span className="font-semibold">Гарын үсэг:</span>
            <span> _____________________</span>
          </footer>
        </div>
        <div className="sticky bottom-4 z-10 mt-auto px-4 pb-4 print:hidden">
          <Button
            onClick={() => globalThis.print()}
            className="h-9 w-full px-3 text-xs shadow-md"
            size="sm"
          >
            Хэвлэх
          </Button>
        </div>
      </div>
    </div>
  );
};
