import { IconStairsUp } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { PanelField, toAmountInput, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useDates } from '~/lib/format.ts';
import { useOrgCurrency } from '~/lib/people.ts';
import type { TierProgress } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

/** The account's progress in each wallet whose tiers follow purchases, by wallet. */
export const useTierProgress = (accountId: string) => {
  const progress = useQuery(
    orpc.loyaltyWallets.tierProgress.queryOptions({ input: { accountId } }),
  );

  return new Map((progress.data ?? []).map((row) => [row.walletId, row]));
};

/** The window in words: "in the last 12 months", "this year", "since Jan 1, 2026". */
const useWindowWords = () => {
  const { t } = useTranslation('sales');
  const dates = useDates();

  return (progress: TierProgress) => {
    switch (progress.tierWindow) {
      case 'rolling':
        return t('tier-window-months-words', 'in the last {{months}} months', {
          months: progress.tierWindowMonths ?? 12,
        });
      case 'calendar_year':
        return t('tier-window-year-words', 'this year');
      case 'lifetime':
        return progress.window.current.from
          ? t('tier-window-since-words', 'since {{date}}', {
              date: dates.date(progress.window.current.from),
            })
          : t('tier-window-total-words', 'in total');
    }
  };
};

/** What the measure came to, and of what the next tier needs: "4,200 of 5,000 spent …". */
const useProgressLine = () => {
  const { t } = useTranslation('sales');
  const windowWords = useWindowWords();

  return (progress: TierProgress, value: string, threshold: string | null) => {
    const words = { value, threshold, window: windowWords(progress) };

    switch (progress.measure) {
      case 'spent':
        return threshold
          ? t('tier-progress-spent', '{{value}} of {{threshold}} spent {{window}}', words)
          : t('tier-progress-spent-top', '{{value}} spent {{window}}', words);
      case 'earned':
        return threshold
          ? t('tier-progress-earned', '{{value}} of {{threshold}} points earned {{window}}', words)
          : t('tier-progress-earned-top', '{{value}} points earned {{window}}', words);
      case 'purchases':
        return threshold
          ? t('tier-progress-purchases', '{{value}} of {{threshold}} purchases {{window}}', words)
          : t('tier-progress-purchases-top', '{{value}} purchases {{window}}', words);
    }
  };
};

/**
 * How far the account is from its next tier in a wallet whose tiers follow purchases: what the
 * window holds, a bar to the next tier and what is left; a calendar year adds last year's.
 */
export const TierProgressRow = ({ progress }: { progress: TierProgress }) => {
  const { t } = useTranslation('sales');
  const { number } = useFormat();
  const currency = useOrgCurrency();
  const line = useProgressLine();
  const { next, previous } = progress;

  // Money is kept in the currency's smallest unit and needs the organisation's currency to show.
  if (progress.measure === 'spent' && !currency) return null;

  const shown = (value: number) =>
    number(progress.measure === 'spent' ? Number(toAmountInput(value, currency ?? '')) : value);

  return (
    <PanelField label={t('tier-progress', 'Tier progress')} icon={IconStairsUp} cell={false}>
      <div className="flex min-w-0 flex-col gap-1 px-2 py-1.5 text-xs">
        <span>{line(progress, shown(progress.current), next ? shown(next.threshold) : null)}</span>
        {next && (
          <progress
            className="h-1.5 w-full overflow-hidden rounded-full bg-muted [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary"
            value={Math.min(progress.current, next.threshold)}
            max={next.threshold}
            aria-label={t('tier-progress', 'Tier progress')}
          />
        )}
        {next && (
          <span className="text-muted-foreground">
            {t('tier-progress-next', '{{remaining}} more for {{tier}}', {
              remaining: shown(next.remaining),
              tier: next.name,
            })}
          </span>
        )}
        {previous !== null && (
          <span className="text-muted-foreground">
            {t('tier-progress-last-year', 'Last year: {{value}}', { value: shown(previous) })}
          </span>
        )}
      </div>
    </PanelField>
  );
};
