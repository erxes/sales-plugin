import { IconAlertTriangle, IconCircleCheck, IconInfoCircle } from '@tabler/icons-react';
import { useMoney } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useOrgCurrency } from '~/lib/people.ts';
import type { PlanPreview } from '~/lib/types.ts';

type Block = PlanPreview['blocks'][number];

type Line = PlanPreview['lines'][number];

/** Why the plan gives nothing here, one setting at a time. */
const useBlockText = () => {
  const { t } = useTranslation('sales');

  const text: Record<Block, string> = {
    dates: t('block-dates', 'Its start and end dates are around another day.'),
    place: t('block-place', 'It holds in other branches, departments, pipelines or stages.'),
    priority: t(
      'block-priority',
      'A POS menu price prices at a POS only, and a deal base price in deals only.',
    ),
    basePlace: t(
      'block-base-place',
      'A deal base price needs a branch, department, board or pipeline.',
    ),
    buyer: t('block-buyer', 'It is not for this buyer.'),
    broker: t('block-broker', 'It is not for this broker.'),
    schedule: t('block-schedule', 'This time is outside its set times.'),
  };

  return (block: Block) => text[block];
};

const Note = ({ tone, children }: { tone: 'good' | 'warn' | 'info'; children: string }) => {
  const Icon = { good: IconCircleCheck, warn: IconAlertTriangle, info: IconInfoCircle }[tone];

  return (
    <p className="flex items-start gap-2 text-sm">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
};

/** Free products, as "Gift × 2". */
const bonusText = (bonus: Line['bonus']) =>
  bonus.map((each) => `${each.name} × ${String(each.quantity)}`).join(', ');

/** One product of the sale: its price here, what the plan gives, and what is paid. */
const LineRow = ({ line }: { line: Line }) => {
  const { t } = useTranslation('sales');
  const money = useMoney();
  const currency = useOrgCurrency() ?? 'MNT';
  const pays = Math.round((line.price - line.discount) * line.quantity);
  const others = line.reasons.map((reason) => reason.planName).join(', ');

  return (
    <div className="grid grid-cols-1 gap-1 py-2 text-sm sm:grid-cols-4 sm:gap-3">
      <div className="min-w-0">
        <p className="truncate font-medium">{line.name}</p>
        <p className="text-xs text-muted-foreground">
          {line.quantity} × {money(line.price, currency)}
          {line.price !== line.listPrice && (
            <span className="ml-1 line-through">{money(line.listPrice, currency)}</span>
          )}
        </p>
        {line.basePlans.length > 0 && (
          <p className="text-xs text-muted-foreground">{line.basePlans.join(', ')}</p>
        )}
      </div>
      <div>
        <p className="text-xs text-muted-foreground">{t('this-plan', 'This plan')}</p>
        {line.inPlan ? (
          <p>
            {line.planDiscount !== 0
              ? t('per-unit-off', '{{amount}} off each', {
                  amount: money(line.planDiscount, currency),
                })
              : line.planBonus.length
                ? ''
                : t('gives-nothing', 'Nothing')}
            {line.planBonus.length > 0 && ` ${t('free', 'Free')}: ${bonusText(line.planBonus)}`}
          </p>
        ) : (
          <p className="text-muted-foreground">{t('not-in-plan', 'Not one of its products')}</p>
        )}
      </div>
      <div>
        <p className="text-xs text-muted-foreground">{t('with-every-plan', 'With every plan')}</p>
        <p>
          {line.discount !== 0
            ? t('per-unit-off', '{{amount}} off each', { amount: money(line.discount, currency) })
            : t('gives-nothing', 'Nothing')}
          {line.bonus.length > 0 && ` ${t('free', 'Free')}: ${bonusText(line.bonus)}`}
        </p>
        {others && <p className="text-xs text-muted-foreground">{others}</p>}
      </div>
      <div className="sm:text-right">
        <p className="text-xs text-muted-foreground">{t('pays', 'Pays')}</p>
        <p className="font-medium tabular-nums">{money(pays, currency)}</p>
      </div>
    </div>
  );
};

/** What trying the sale showed: what keeps the plan out, then each product's prices. */
export const TryResult = ({ result }: { result: PlanPreview }) => {
  const { t } = useTranslation('sales');
  const blockText = useBlockText();

  return (
    <div className="flex flex-col gap-2 border-t pt-4">
      {!result.active && (
        <Note tone="info">
          {t('try-not-active', 'The plan is not active: it gives this once it is.')}
        </Note>
      )}
      {result.blocks.length === 0 ? (
        <Note tone="good">{t('try-holds', 'The plan holds for this sale.')}</Note>
      ) : (
        result.blocks.map((block) => (
          <Note key={block} tone="warn">
            {blockText(block)}
          </Note>
        ))
      )}
      <div className="flex flex-col divide-y">
        {result.lines.map((line) => (
          <LineRow key={line.itemId} line={line} />
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {t('try-zone', 'Times are on the organisation clock ({{zone}}).', {
          zone: result.timeZone,
        })}
      </p>
    </div>
  );
};
