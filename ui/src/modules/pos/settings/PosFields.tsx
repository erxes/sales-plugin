import {
  IconBox,
  IconBoxOff,
  IconClipboardList,
  IconLock,
  IconNumbers,
  IconUserShield,
  IconWorld,
} from '@tabler/icons-react';
import { Input, Textarea } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { CategoriesPicker, ProductSelect } from '~/components/catalogPickers.tsx';
import { FormRow, FormSection, SwitchRow } from '~/components/FormSheet.tsx';
import { MultiPicker } from '~/components/Picker.tsx';
import { MembersPicker } from '~/components/pickers.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { isOrderType, ORDER_TYPES, useOrderTypeLabels } from '@/pos/labels.ts';
import type { PosDraft } from './posDraft.ts';

type Props = { draft: PosDraft; set: (change: Partial<PosDraft>) => void };

/** A number input that reports a number, or null when cleared. */
const numberOf = (text: string) => (text === '' ? null : Number(text));

/** Name, who works the till, and whether it is a web shop. */
export const GeneralFields = ({ draft, set }: Props) => {
  const { t } = useTranslation('sales');

  return (
    <FormSection title={t('general', 'General')}>
      <FormRow id="pos-name" label={t('name', 'Name')} icon={FIELD_ICONS.name}>
        <Input
          id="pos-name"
          required
          maxLength={200}
          value={draft.name}
          onChange={(event) => set({ name: event.target.value })}
        />
      </FormRow>
      <SwitchRow
        label={t('pos-online', 'Online')}
        icon={IconWorld}
        text={t('pos-online-hint', 'A web shop or QR menu, not a till')}
        checked={draft.isOnline ?? false}
        onChange={(isOnline) => set({ isOnline })}
      />
      <FormRow
        id="pos-description"
        label={t('description', 'Description')}
        icon={FIELD_ICONS.description}
      >
        <Textarea
          id="pos-description"
          rows={2}
          maxLength={2000}
          value={draft.description ?? ''}
          onChange={(event) => set({ description: event.target.value || null })}
        />
      </FormRow>
      {draft.isOnline && (
        <FormRow id="pos-domain" label={t('pos-domain', 'Web address')} icon={IconWorld}>
          <Input
            id="pos-domain"
            maxLength={300}
            value={draft.pdomain ?? ''}
            onChange={(event) => set({ pdomain: event.target.value || null })}
          />
        </FormRow>
      )}
      <FormRow label={t('pos-admins', 'Admins')} icon={IconUserShield}>
        <MembersPicker
          variant="outline"
          className="w-full"
          label={t('pos-admins', 'Admins')}
          value={draft.adminIds ?? []}
          onChange={(adminIds) => set({ adminIds })}
        />
      </FormRow>
      <FormRow label={t('pos-cashiers', 'Cashiers')} icon={FIELD_ICONS.cashier}>
        <MembersPicker
          variant="outline"
          className="w-full"
          label={t('pos-cashiers', 'Cashiers')}
          value={draft.cashierIds ?? []}
          onChange={(cashierIds) => set({ cashierIds })}
        />
      </FormRow>
    </FormSection>
  );
};

/** Order numbers, order types and the till's lock. */
const OrderFields = ({ draft, set }: Props) => {
  const { t } = useTranslation('sales');
  const types = useOrderTypeLabels();

  return (
    <>
      <FormRow
        id="pos-begin-number"
        label={t('pos-begin-number', "A day's first order number")}
        icon={FIELD_ICONS.number}
      >
        <Input
          id="pos-begin-number"
          maxLength={30}
          value={draft.beginNumber ?? ''}
          onChange={(event) => set({ beginNumber: event.target.value || null })}
        />
      </FormRow>
      <FormRow
        id="pos-max-skip"
        label={t('pos-max-skip', 'Numbers it may skip')}
        icon={FIELD_ICONS.number}
      >
        <Input
          id="pos-max-skip"
          type="number"
          min={0}
          step={1}
          value={draft.maxSkipNumber ?? ''}
          onChange={(event) => set({ maxSkipNumber: numberOf(event.target.value) })}
        />
      </FormRow>
      <FormRow label={t('pos-order-types', 'Order types')} icon={FIELD_ICONS.orderType}>
        <MultiPicker
          variant="outline"
          className="w-full"
          label={t('pos-order-types', 'Order types')}
          placeholder={t('all-types', 'All types')}
          values={draft.allowTypes ?? []}
          onChange={(values) => set({ allowTypes: values.filter(isOrderType) })}
          options={ORDER_TYPES.map((type) => ({ value: type, label: types[type] }))}
        />
      </FormRow>
      <FormRow
        id="pos-password"
        label={t('pos-password', 'Password for protected actions')}
        icon={IconLock}
      >
        <Input
          id="pos-password"
          type="password"
          autoComplete="new-password"
          maxLength={100}
          value={draft.orderPassword ?? ''}
          onChange={(event) => set({ orderPassword: event.target.value || null })}
        />
      </FormRow>
    </>
  );
};

/** The service charge and the menu the till opens on. */
const ChargeFields = ({ draft, set }: Props) => {
  const { t } = useTranslation('sales');

  return (
    <>
      <FormRow
        id="pos-service-charge"
        label={t('pos-service-charge', 'Service charge, %')}
        icon={FIELD_ICONS.percent}
      >
        <Input
          id="pos-service-charge"
          type="number"
          min={0}
          max={100}
          step="any"
          value={draft.serviceChargePercent ?? 0}
          onChange={(event) => set({ serviceChargePercent: Number(event.target.value) })}
        />
      </FormRow>
      <FormRow
        label={t('pos-service-product', 'Service charge product')}
        icon={FIELD_ICONS.product}
      >
        <ProductSelect
          label={t('pos-service-product', 'Service charge product')}
          empty={t('none', 'None')}
          value={draft.serviceChargeProductId}
          onChange={(serviceChargeProductId) => set({ serviceChargeProductId })}
        />
      </FormRow>
      <FormRow
        label={t('pos-initial-categories', 'Categories the till opens on')}
        icon={FIELD_ICONS.category}
      >
        <CategoriesPicker
          label={t('pos-initial-categories', 'Categories the till opens on')}
          empty={t('all-categories', 'All categories')}
          value={draft.initialCategoryIds ?? []}
          onChange={(initialCategoryIds) => set({ initialCategoryIds })}
        />
      </FormRow>
    </>
  );
};

export const TillFields = (props: Props) => {
  const { t } = useTranslation('sales');

  return (
    <FormSection title={t('pos-till', 'Till')}>
      <OrderFields {...props} />
      <ChargeFields {...props} />
    </FormSection>
  );
};

/** Stock checks, whole quantities and eBarimt receipts. */
export const RuleFields = ({ draft, set }: Props) => {
  const { t } = useTranslation('sales');

  return (
    <FormSection title={t('pos-rules', 'Selling rules')}>
      <SwitchRow
        label={t('stock', 'Stock')}
        icon={IconBox}
        text={t('pos-show-remainder', 'Show stock on the till')}
        checked={draft.showRemainder ?? false}
        onChange={(showRemainder) => set({ showRemainder })}
      />
      <SwitchRow
        label={t('stock-check', 'Stock check')}
        icon={IconBoxOff}
        text={t('pos-check-remainder', 'Refuse to sell what is out of stock')}
        checked={draft.checkRemainder ?? false}
        onChange={(checkRemainder) => set({ checkRemainder })}
      />
      {draft.checkRemainder && (
        <FormRow
          label={t('pos-check-exclude', 'Sell these categories without stock')}
          icon={FIELD_ICONS.category}
        >
          <CategoriesPicker
            className="w-full"
            label={t('pos-check-exclude', 'Sell these categories without stock')}
            empty={t('no-categories', 'No categories')}
            value={draft.checkExcludeCategoryIds ?? []}
            onChange={(checkExcludeCategoryIds) => set({ checkExcludeCategoryIds })}
          />
        </FormRow>
      )}
      <SwitchRow
        label={t('stock-counts', 'Stock counts')}
        icon={IconClipboardList}
        text={t('pos-save-remainder', 'Keep stock counts from the till')}
        checked={draft.saveRemainder ?? false}
        onChange={(saveRemainder) => set({ saveRemainder })}
      />
      <SwitchRow
        label={t('quantities', 'Quantities')}
        icon={IconNumbers}
        text={t('pos-ban-fractions', 'Whole quantities only')}
        checked={draft.banFractions ?? false}
        onChange={(banFractions) => set({ banFractions })}
      />
      <SwitchRow
        label={t('ebarimt', 'eBarimt')}
        icon={FIELD_ICONS.tax}
        text={t('pos-issue-ebarimt', 'Issue an eBarimt receipt for each paid order')}
        checked={draft.issueEbarimt ?? false}
        onChange={(issueEbarimt) => set({ issueEbarimt })}
      />
      {draft.issueEbarimt && (
        <p className="text-xs text-muted-foreground">
          {t(
            'pos-ebarimt-hint',
            'Receipts go out with the organisation’s eBarimt settings, which must be turned on.',
          )}
        </p>
      )}
    </FormSection>
  );
};
