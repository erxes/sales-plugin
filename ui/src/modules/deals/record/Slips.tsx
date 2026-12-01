import { IconPrinter } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, PanelSection, useFormat, useMoney } from 'erxes-ui';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorState, Loading } from '~/components/States.tsx';
import { printElement } from '~/lib/print.ts';
import type { DealDetail, Slip } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

/** The buyer as the slip names them: name, then their code (a company's registration number). */
const buyerOf = (slip: Slip) => [slip.customerName, slip.customerCode].filter(Boolean).join(' · ');

/**
 * What one branch and department prepare: the header, the deal and when it came in, the buyer,
 * the lines with their codes and prices, the total, the footer.
 */
const SlipView = ({ slip }: { slip: Slip }) => {
  const { t } = useTranslation('sales');
  const money = useMoney();
  const format = useFormat();
  const team = [slip.branchName, slip.departmentName].filter(Boolean).join(' · ');
  const buyer = buyerOf(slip);

  return (
    <article className="flex break-after-page flex-col gap-3 border-b py-4 text-sm last:border-b-0">
      {slip.headerText && <p className="whitespace-pre-line">{slip.headerText}</p>}
      <span className="flex flex-col">
        <span className="font-semibold">
          {[slip.dealNumber, slip.dealName].filter(Boolean).join(' ')}
        </span>
        <span className="text-muted-foreground">{format.dateTime(slip.enteredAt)}</span>
        {team && <span>{team}</span>}
        {buyer && <span>{t('buyer-is', 'Buyer: {{buyer}}', { buyer })}</span>}
      </span>
      <table className="w-full">
        <thead>
          <tr className="text-left text-muted-foreground">
            <th className="font-normal">{t('product', 'Product')}</th>
            <th className="text-right font-normal">{t('unit-price', 'Unit price')}</th>
            <th className="text-right font-normal">{t('quantity', 'Quantity')}</th>
            <th className="text-right font-normal">{t('amount', 'Amount')}</th>
          </tr>
        </thead>
        <tbody>
          {slip.lines.map((line) => (
            <tr key={line.id}>
              <td>{[line.code, line.name].filter(Boolean).join(' · ')}</td>
              <td className="text-right tabular-nums">{money(line.unitPrice, line.currency)}</td>
              <td className="text-right tabular-nums">
                {line.quantity} {line.unit ?? ''}
              </td>
              <td className="text-right tabular-nums">{money(line.amount, line.currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <span className="flex justify-between font-semibold">
        <span>{t('total', 'Total')}</span>
        <span className="tabular-nums">{money(slip.amount, slip.currency)}</span>
      </span>
      {slip.footerText && <p className="whitespace-pre-line">{slip.footerText}</p>}
    </article>
  );
};

/**
 * The deal's slips, one per branch and department, with Print; shown only when
 * its stage prints slips. A section of the deal's panel, as its other lists are.
 */
export const DealSlips = ({ deal }: { deal: DealDetail }) => {
  const { t } = useTranslation('sales');
  const configs = useQuery({ ...orpc.places.list.queryOptions(), staleTime: 60_000 });
  const prints = configs.data?.some((config) => config.stageId === deal.stageId && config.print);

  const slips = useQuery({
    ...orpc.places.slips.queryOptions({ input: { dealId: deal.id } }),
    enabled: Boolean(prints),
  });

  const sheet = useRef<HTMLDivElement>(null);

  if (!prints) return null;

  return (
    <PanelSection title={t('slips', 'Slips')}>
      {slips.error && <ErrorState error={slips.error} retry={() => void slips.refetch()} />}
      {slips.isPending && <Loading />}
      {slips.data?.length === 0 && (
        <p className="text-xs text-muted-foreground">
          {t('no-slips', 'No lines are placed for a slip yet.')}
        </p>
      )}
      <div ref={sheet}>
        {slips.data?.map((slip) => (
          <SlipView key={`${slip.branchId}-${slip.departmentId}`} slip={slip} />
        ))}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        tone="muted"
        className="self-start"
        disabled={!slips.data?.length}
        onClick={() => sheet.current && printElement(sheet.current)}
      >
        <IconPrinter />
        {t('print', 'Print')}
      </Button>
    </PanelSection>
  );
};
