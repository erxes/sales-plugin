import { Input, Textarea } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { CategoriesPicker, ProductSelect } from '../../components/catalogPickers.tsx';
import { Field, SwitchField } from '../../components/Field.tsx';
import { MultiPicker } from '../../components/Picker.tsx';
import { MembersPicker } from '../../components/pickers.tsx';
import { isOrderType, ORDER_TYPES, useOrderTypeLabels } from '../../pos/labels.ts';
import type { PosDraft } from './posDraft.ts';

type Props = { draft: PosDraft; set: (change: Partial<PosDraft>) => void };

/** A number input that reports a number, or null when cleared. */
const numberOf = (text: string) => (text === '' ? null : Number(text));

/** Name, who works the till, and whether it is a web shop. */
export const GeneralFields = ({ draft, set }: Props) => {
  const { t } = useTranslation('sales');

  return (
    <section className="grid gap-4 sm:grid-cols-2">
      <Field id="pos-name" label={t('name', 'Name')}>
        <Input
          id="pos-name"
          required
          maxLength={200}
          value={draft.name}
          onChange={(event) => set({ name: event.target.value })}
        />
      </Field>
      <Field label={t('pos-online', 'Online')}>
        <span className="flex h-9 items-center gap-2">
          <SwitchField
            label={t('pos-online-hint', 'A web shop or QR menu, not a till')}
            checked={draft.isOnline ?? false}
            onChange={(isOnline) => set({ isOnline })}
          />
        </span>
      </Field>
      <span className="sm:col-span-2">
        <Field id="pos-description" label={t('description', 'Description')}>
          <Textarea
            id="pos-description"
            rows={2}
            maxLength={2000}
            value={draft.description ?? ''}
            onChange={(event) => set({ description: event.target.value || null })}
          />
        </Field>
      </span>
      {draft.isOnline && (
        <Field id="pos-domain" label={t('pos-domain', 'Web address')}>
          <Input
            id="pos-domain"
            maxLength={300}
            value={draft.pdomain ?? ''}
            onChange={(event) => set({ pdomain: event.target.value || null })}
          />
        </Field>
      )}
      <Field label={t('pos-admins', 'Admins')}>
        <MembersPicker
          variant="outline"
          label={t('pos-admins', 'Admins')}
          value={draft.adminIds ?? []}
          onChange={(adminIds) => set({ adminIds })}
        />
      </Field>
      <Field label={t('pos-cashiers', 'Cashiers')}>
        <MembersPicker
          variant="outline"
          label={t('pos-cashiers', 'Cashiers')}
          value={draft.cashierIds ?? []}
          onChange={(cashierIds) => set({ cashierIds })}
        />
      </Field>
    </section>
  );
};

/** Order numbers, order types and the till's lock. */
const OrderFields = ({ draft, set }: Props) => {
  const { t } = useTranslation('sales');
  const types = useOrderTypeLabels();

  return (
    <>
      <Field id="pos-begin-number" label={t('pos-begin-number', "A day's first order number")}>
        <Input
          id="pos-begin-number"
          maxLength={30}
          value={draft.beginNumber ?? ''}
          onChange={(event) => set({ beginNumber: event.target.value || null })}
        />
      </Field>
      <Field id="pos-max-skip" label={t('pos-max-skip', 'Numbers it may skip')}>
        <Input
          id="pos-max-skip"
          type="number"
          min={0}
          step={1}
          value={draft.maxSkipNumber ?? ''}
          onChange={(event) => set({ maxSkipNumber: numberOf(event.target.value) })}
        />
      </Field>
      <Field label={t('pos-order-types', 'Order types')}>
        <MultiPicker
          variant="outline"
          label={t('pos-order-types', 'Order types')}
          placeholder={t('all-types', 'All types')}
          values={draft.allowTypes ?? []}
          onChange={(values) => set({ allowTypes: values.filter(isOrderType) })}
          options={ORDER_TYPES.map((type) => ({ value: type, label: types[type] }))}
        />
      </Field>
      <Field id="pos-password" label={t('pos-password', 'Password for protected actions')}>
        <Input
          id="pos-password"
          type="password"
          autoComplete="new-password"
          maxLength={100}
          value={draft.orderPassword ?? ''}
          onChange={(event) => set({ orderPassword: event.target.value || null })}
        />
      </Field>
    </>
  );
};

/** The service charge and the menu the till opens on. */
const ChargeFields = ({ draft, set }: Props) => {
  const { t } = useTranslation('sales');

  return (
    <>
      <Field id="pos-service-charge" label={t('pos-service-charge', 'Service charge, %')}>
        <Input
          id="pos-service-charge"
          type="number"
          min={0}
          max={100}
          step="any"
          value={draft.serviceChargePercent ?? 0}
          onChange={(event) => set({ serviceChargePercent: Number(event.target.value) })}
        />
      </Field>
      <Field label={t('pos-service-product', 'Service charge product')}>
        <ProductSelect
          label={t('pos-service-product', 'Service charge product')}
          empty={t('none', 'None')}
          value={draft.serviceChargeProductId}
          onChange={(serviceChargeProductId) => set({ serviceChargeProductId })}
        />
      </Field>
      <Field label={t('pos-initial-categories', 'Categories the till opens on')}>
        <CategoriesPicker
          label={t('pos-initial-categories', 'Categories the till opens on')}
          empty={t('all-categories', 'All categories')}
          value={draft.initialCategoryIds ?? []}
          onChange={(initialCategoryIds) => set({ initialCategoryIds })}
        />
      </Field>
    </>
  );
};

export const TillFields = (props: Props) => {
  const { t } = useTranslation('sales');

  return (
    <section className="grid gap-4 sm:grid-cols-2" aria-labelledby="pos-till-heading">
      <h2 id="pos-till-heading" className="text-sm font-semibold sm:col-span-2">
        {t('pos-till', 'Till')}
      </h2>
      <OrderFields {...props} />
      <ChargeFields {...props} />
    </section>
  );
};

/** Stock checks, whole quantities and eBarimt receipts. */
export const RuleFields = ({ draft, set }: Props) => {
  const { t } = useTranslation('sales');

  return (
    <section className="flex flex-col gap-3" aria-labelledby="pos-rules-heading">
      <h2 id="pos-rules-heading" className="text-sm font-semibold">
        {t('pos-rules', 'Selling rules')}
      </h2>
      <SwitchField
        label={t('pos-show-remainder', 'Show stock on the till')}
        checked={draft.showRemainder ?? false}
        onChange={(showRemainder) => set({ showRemainder })}
      />
      <SwitchField
        label={t('pos-check-remainder', 'Refuse to sell what is out of stock')}
        checked={draft.checkRemainder ?? false}
        onChange={(checkRemainder) => set({ checkRemainder })}
      />
      {draft.checkRemainder && (
        <Field label={t('pos-check-exclude', 'Sell these categories without stock')}>
          <CategoriesPicker
            className="max-w-md"
            label={t('pos-check-exclude', 'Sell these categories without stock')}
            empty={t('no-categories', 'No categories')}
            value={draft.checkExcludeCategoryIds ?? []}
            onChange={(checkExcludeCategoryIds) => set({ checkExcludeCategoryIds })}
          />
        </Field>
      )}
      <SwitchField
        label={t('pos-save-remainder', 'Keep stock counts from the till')}
        checked={draft.saveRemainder ?? false}
        onChange={(saveRemainder) => set({ saveRemainder })}
      />
      <SwitchField
        label={t('pos-ban-fractions', 'Whole quantities only')}
        checked={draft.banFractions ?? false}
        onChange={(banFractions) => set({ banFractions })}
      />
      <SwitchField
        label={t('pos-issue-ebarimt', 'Issue an eBarimt receipt for each paid order')}
        checked={draft.issueEbarimt ?? false}
        onChange={(issueEbarimt) => set({ issueEbarimt })}
      />
      {draft.issueEbarimt && (
        <p className="text-sm text-muted-foreground">
          {t(
            'pos-ebarimt-hint',
            'Receipts go out with the organisation’s eBarimt settings, which must be turned on.',
          )}
        </p>
      )}
    </section>
  );
};
