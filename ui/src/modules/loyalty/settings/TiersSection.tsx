import { IconArrowDown, IconArrowUp, IconPlus, IconTrash } from '@tabler/icons-react';
import { Button, Input } from 'erxes-ui';
import { useFieldArray, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import type { LoyaltyWallet } from '~/lib/types.ts';
import type { WalletDraft } from './walletDraft.ts';

/**
 * The tiers, lowest first. A renamed tier keeps its accounts; a removed one is retired, kept on
 * the accounts that hold it, and comes back when listed again by name.
 */
export const TiersSection = ({ wallet }: { wallet?: LoyaltyWallet }) => {
  const { t } = useTranslation('sales');
  const { control, register } = useFormContext<WalletDraft>();
  const tiers = useFieldArray({ control, name: 'tiers', keyName: 'rowId' });
  const retired = (wallet?.tiers ?? []).filter((tier) => tier.deprecated);

  return (
    <SettingsSection
      title={t('tiers', 'Tiers')}
      description={t('tiers-hint', 'Levels an account moves through, lowest first.')}
      action={
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => tiers.append({ name: '' })}
        >
          <IconPlus />
          {t('add-tier', 'Add tier')}
        </Button>
      }
    >
      {tiers.fields.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {t('no-tiers', 'No tiers: accounts only hold points.')}
        </p>
      )}
      <ol className="flex flex-col gap-2">
        {tiers.fields.map((tier, index) => (
          <li key={tier.rowId} className="flex items-center gap-2">
            <span className="w-6 text-right text-xs text-muted-foreground tabular-nums">
              {index + 1}
            </span>
            <Input
              aria-label={t('tier-name', 'Tier name')}
              maxLength={100}
              {...register(`tiers.${index}.name`)}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t('move-up', 'Move up')}
              disabled={index === 0}
              onClick={() => tiers.move(index, index - 1)}
            >
              <IconArrowUp />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t('move-down', 'Move down')}
              disabled={index === tiers.fields.length - 1}
              onClick={() => tiers.move(index, index + 1)}
            >
              <IconArrowDown />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t('remove', 'Remove')}
              onClick={() => tiers.remove(index)}
            >
              <IconTrash />
            </Button>
          </li>
        ))}
      </ol>
      {retired.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {t('retired-tiers', 'Retired: {{names}}. Add one by the same name to bring it back.', {
            names: retired.map((tier) => tier.name).join(', '),
          })}
        </p>
      )}
    </SettingsSection>
  );
};
