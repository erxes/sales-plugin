import { useMoney } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useTags, useViews } from '~/components/groupPickers.tsx';
import { usePlaceName } from '~/components/teamPickers.tsx';
import { useOrgCurrency, useProductCategories } from '~/lib/people.ts';
import type { PlaceDraft } from './placesDraft.ts';

type Named = { id: string; name: string };

/** The names of `ids`, two of them and how many more: `Drinks, Snacks +2`. */
const namesOf = (ids: string[], records: Named[]) => {
  const names = ids.map((id) => records.find((record) => record.id === id)?.name ?? '…');

  return names.length > 2
    ? `${names.slice(0, 2).join(', ')} +${names.length - 2}`
    : names.join(', ');
};

/**
 * A rule in a few words, for its folded card: the products it takes, then where they go:
 * `Drinks · Cold · a package or more` and `Warehouse`.
 */
export const useRuleSummary = () => {
  const { t } = useTranslation('sales');
  const money = useMoney();
  const currency = useOrgCurrency() ?? 'MNT';
  const categories = useProductCategories().data?.data ?? [];
  const tags = useTags('product').data?.data ?? [];
  const views = useViews('product').data?.data ?? [];
  const placeName = usePlaceName();

  return (rule: PlaceDraft) => {
    const { scope } = rule;

    const leftOut =
      scope.excludeProductIds.length + scope.excludeCategoryIds.length + scope.excludeTagIds.length;

    const what = [
      namesOf(scope.categoryIds, categories),
      namesOf(scope.tagIds, tags),
      namesOf(scope.viewIds, views),
      leftOut > 0 && t('summary-except', 'except {{count}}', { count: leftOut }),
      rule.moreThanQuantity !== null &&
        t('summary-quantity-above', 'quantity over {{n}}', { n: rule.moreThanQuantity }),
      rule.lessThanQuantity !== null &&
        t('summary-quantity-below', 'quantity under {{n}}', { n: rule.lessThanQuantity }),
      rule.moreThanPrice !== null &&
        t('summary-price-above', 'price over {{amount}}', {
          amount: money(rule.moreThanPrice, currency),
        }),
      rule.lessThanPrice !== null &&
        t('summary-price-below', 'price under {{amount}}', {
          amount: money(rule.lessThanPrice, currency),
        }),
      rule.packages === 'less' && t('summary-packages-less', 'less than a package'),
      rule.packages === 'at_least' && t('summary-packages-at-least', 'a package or more'),
    ].filter(Boolean);

    return {
      what: what.join(' · ') || t('every-product', 'Every product'),
      where: placeName(rule) || t('no-place-yet', 'No branch or department yet'),
    };
  };
};
