import { amountStep, Form, InputGroup, useFormat } from 'erxes-ui';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { SettingField, SettingRows } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import type { WalletDraft } from './walletDraft.ts';

/** An amount in the organisation's currency, the currency after the box. */
const AmountRow = ({
  name,
  label,
  description,
  currency,
}: {
  name: 'currencyRatio' | 'pointValue';
  label: string;
  description: string;
  currency: string;
}) => {
  const { control } = useFormContext<WalletDraft>();

  return (
    <SettingField
      control={control}
      name={name}
      label={label}
      description={description}
      row
      controlInside
    >
      {(field) => (
        <InputGroup>
          <Form.Control>
            <InputGroup.Input
              type="number"
              min={0}
              step={amountStep(currency)}
              name={field.name}
              ref={field.ref}
              onBlur={field.onBlur}
              value={field.value}
              onChange={(event) => field.onChange(event.target.value)}
            />
          </Form.Control>
          <InputGroup.Addon align="end">
            <span className="text-xs text-muted-foreground">{currency}</span>
          </InputGroup.Addon>
        </InputGroup>
      )}
    </SettingField>
  );
};

/** What a purchase earns and what a point pays, and the share of spending that comes back. */
export const PointsSection = ({ currency }: { currency: string }) => {
  const { t } = useTranslation('sales');
  const { number } = useFormat();
  const { control } = useFormContext<WalletDraft>();
  const [ratio, value] = useWatch({ control, name: ['currencyRatio', 'pointValue'] });
  const back = Number(ratio) > 0 ? (Number(value) / Number(ratio)) * 100 : 0;

  return (
    <SettingsSection
      title={t('points-worth', 'Points')}
      description={t('points-worth-hint', 'What a purchase earns and what a point is worth.')}
    >
      <SettingRows>
        <AmountRow
          name="currencyRatio"
          currency={currency}
          label={t('spend-per-point', 'Spent for one point')}
          description={t('spend-per-point-hint', 'How much a purchase spends to earn one point.')}
        />
        <AmountRow
          name="pointValue"
          currency={currency}
          label={t('point-value', 'One point pays')}
          description={t('point-value-hint', 'How much one point takes off a purchase.')}
        />
      </SettingRows>
      {back > 0 && (
        <p className="rounded-md bg-muted px-3 py-2 text-sm">
          {t('points-back', 'Members get {{percent}}% of what they spend back in points.', {
            percent: number(Math.round(back * 100) / 100),
          })}
        </p>
      )}
    </SettingsSection>
  );
};
