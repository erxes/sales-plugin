import { Badge, Tooltip } from 'erxes-ui';
import type { PricedLine } from '@/hooks/useCartPrices';
import { useConfig } from '@/hooks/useConfig';
import { formatMoney } from '@/lib/money';
import { formatReason } from '@/lib/pricingReason';

const givenOf = (line: PricedLine | undefined) =>
  (line?.discounts ?? []).filter((one) => one.kind !== 'direct');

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

  if (!percent) return <span className="tabular-nums">{formatMoney(unitPrice, currency)}</span>;

  return (
    <>
      <span className="tabular-nums">
        {formatMoney(Math.round((unitPrice * (100 - percent)) / 100), currency)}
      </span>
      <s className="text-3xs text-muted-foreground">{formatMoney(unitPrice, currency)}</s>
      <Badge variant="success" size="sm">
        −{Number(percent.toFixed(1))}%
      </Badge>
    </>
  );
};

export const LineReason = ({ line }: { line: PricedLine | undefined }) => {
  const given = givenOf(line).filter((one) => one.title);

  if (!given.length) return null;

  const reasons = given.flatMap((one) => one.reasons ?? []);
  const windowed = reasons.find((reason) => reason.window);

  return (
    <Tooltip.Provider>
      <Tooltip>
        <Tooltip.Trigger
          render={<small className="mt-0.5 block truncate text-3xs text-success-text" />}
        >
          {windowed ? formatReason(windowed) : given.map((one) => one.title).join(', ')}
        </Tooltip.Trigger>
        <Tooltip.Content className="max-w-xs">
          {given.map((one) =>
            one.reasons?.length ? (
              one.reasons.map((reason) => (
                <p key={`${reason.planId}-${reason.kind}`}>{formatReason(reason)}</p>
              ))
            ) : (
              <p key={one.kind}>{one.title}</p>
            ),
          )}
        </Tooltip.Content>
      </Tooltip>
    </Tooltip.Provider>
  );
};
