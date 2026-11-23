import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import type { PricedLine } from '@/hooks/useCartPrices';
import { useConfig } from '@/hooks/useConfig';
import { formatMoney } from '@/lib/money';
import { formatReason } from '@/lib/pricingReason';

/** What priced the line for the order: the plans and a coupon; the cashier's discount shows on the order. */
const givenOf = (line: PricedLine | undefined) =>
  (line?.discounts ?? []).filter((one) => one.kind !== 'direct');

/** The line's price after what priced it, struck through from its list price, with the percent. */
export const LinePrice = ({
  unitPrice,
  line,
}: {
  unitPrice: number;
  line: PricedLine | undefined;
}) => {
  const { currency } = useConfig();

  const percent = Math.min(
    100,
    givenOf(line).reduce((sum, one) => sum + one.percent, 0),
  );

  if (!percent) return <span className="ml-2 text-xs">{formatMoney(unitPrice, currency)}</span>;

  return (
    <>
      <span className="ml-2 text-xs">
        {formatMoney(Math.round((unitPrice * (100 - percent)) / 100), currency)}
      </span>
      <s className="ml-1 text-[10px] text-muted-foreground">{formatMoney(unitPrice, currency)}</s>
      <span className="ml-1 rounded-sm bg-green-100 px-1 text-[10px] font-semibold text-green-700">
        −{Number(percent.toFixed(1))}%
      </span>
    </>
  );
};

/** Why the line costs less: a scheduled plan's window, else the plans' and coupon's names; all on hover. */
export const LineReason = ({ line }: { line: PricedLine | undefined }) => {
  const given = givenOf(line).filter((one) => one.title);

  if (!given.length) return null;

  const reasons = given.flatMap((one) => one.reasons ?? []);
  const windowed = reasons.find((reason) => reason.window);

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <small className="mt-0.5 block truncate text-[10px] leading-3 text-green-700">
            {windowed ? formatReason(windowed) : given.map((one) => one.title).join(', ')}
          </small>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs">
          {given.map((one) =>
            one.reasons?.length ? (
              one.reasons.map((reason) => (
                <p key={`${reason.planId}-${reason.kind}`}>{formatReason(reason)}</p>
              ))
            ) : (
              <p key={one.kind}>{one.title}</p>
            ),
          )}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};
