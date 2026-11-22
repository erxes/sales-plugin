import { IconBuildingStore, IconPlus } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useFieldArray, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { paths } from '~/layout/paths.ts';
import { useMe } from '~/lib/me.ts';
import type { ScoreCampaign } from '@/loyalty/scores/labels.ts';
import type { CampaignDraft } from './campaignDraft.ts';
import { DealRuleEditor } from './DealRuleEditor.tsx';
import { blankRule } from './dealRuleDraft.ts';

/** The POS whose paid orders earn the campaign; a POS names it in its own settings. */
const PosEarners = ({ names }: { names: string[] }) => {
  const { t } = useTranslation('sales');
  const managesPos = useMe().can('pos.manage');

  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground">
      <IconBuildingStore className="size-4 flex-none" />
      <span>
        {names.length
          ? t('pos-earn-it', 'Orders of {{names}} earn it.', { names: names.join(', ') })
          : t('no-pos-earn-it', 'No POS earns it.')}{' '}
        {managesPos && (
          <Link to={paths.settingsPosList} className="text-primary hover:underline">
            {t('pos-earn-set', 'A POS picks its campaign in its loyalty settings.')}
          </Link>
        )}
      </span>
    </p>
  );
};

/**
 * Where the campaign earns: the deal stages that earn and give back its points, saved with the
 * campaign, and the POS that earn it.
 */
export const EarnPlacesSection = ({
  campaign,
  currency,
  canChange,
}: {
  campaign?: ScoreCampaign;
  currency: string;
  canChange: boolean;
}) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<CampaignDraft>();
  const rules = useFieldArray({ control, name: 'rules' });

  return (
    <SettingsSection
      title={t('where-it-earns-title', 'Where it earns')}
      description={t(
        'where-it-earns-hint',
        'A deal earns the points when it enters an earning stage, and gives them back when it enters a give-back stage. Where rules overlap, the narrowest counts.',
      )}
      action={
        canChange && (
          <Button variant="outline" size="sm" onClick={() => rules.append(blankRule())}>
            <IconPlus />
            {t('add-earning-place', 'Add stages')}
          </Button>
        )
      }
    >
      {rules.fields.map((rule, index) => (
        <DealRuleEditor
          key={rule.id}
          gives="points"
          index={index}
          currency={currency}
          canChange={canChange}
          onRemove={() => rules.remove(index)}
        />
      ))}
      {!rules.fields.length && (
        <p className="text-sm text-muted-foreground">
          {t('deals-earn-nothing', 'Deals earn nothing from this campaign yet.')}
        </p>
      )}
      <PosEarners names={campaign?.posNames ?? []} />
    </SettingsSection>
  );
};
