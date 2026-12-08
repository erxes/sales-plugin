import { IconCornerDownLeft, IconX } from '@tabler/icons-react';
import { Button, Input, Kbd, usePageHotkey, useMoney } from 'erxes-ui';
import { type KeyboardEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CurrencySelect } from '~/components/CurrencySelect.tsx';
import type { DealDetail, PaymentType } from '~/lib/types.ts';
import { DealInvoices, OnlineRow } from './DealInvoices.tsx';
import { PayCards } from './PayCards.tsx';
import { type DealMoney, type PayRow, payTypesOf } from './payDraft.ts';
import { type PayDraft, usePayDraft } from './usePayDraft.ts';

/** One payment being typed: its type, the customer's code when the type takes it, its currency and amount. */
const PayRowLine = ({
  row,
  payment,
  pay,
  multi,
  onEscape,
}: {
  row: PayRow;
  payment: PaymentType | undefined;
  pay: PayDraft;
  /** The deal is paid in more than one currency, so the row names its own. */
  multi: boolean;
  onEscape: (event: KeyboardEvent) => void;
}) => {
  const { t } = useTranslation('sales');
  const title = payment?.title ?? row.type;

  return (
    <div className="flex items-center gap-2 rounded-md border px-3 py-2">
      <span className="min-w-0 flex-1 truncate text-sm font-medium">{title}</span>
      {payment?.requireCode && pay.needsCode && (
        <Input
          className="w-44"
          value={pay.code}
          placeholder={t('customer-code', 'Customer’s code')}
          aria-label={t('customer-code-of', 'Customer’s code for {{name}}', { name: title })}
          onChange={(event) => pay.setCode(event.target.value)}
          onKeyDown={onEscape}
        />
      )}
      {multi && !payment?.programId && (
        <CurrencySelect
          variant="outline"
          className="w-24"
          label={t('currency-of', 'Currency of {{name}}', { name: title })}
          value={row.currency}
          onChange={(currency) => pay.setCurrency(row.key, currency)}
        />
      )}
      <Input
        inputMode="decimal"
        className="w-36 text-right"
        value={row.text}
        aria-label={t('amount-of', 'Amount of {{name}}', { name: title })}
        onChange={(event) => pay.setText(row.key, event.target.value)}
        onKeyDown={onEscape}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t('remove-payment', 'Remove {{name}}', { name: title })}
        onClick={() => pay.remove(row.key)}
      >
        <IconX />
      </Button>
    </div>
  );
};

/**
 * What the draft leaves in the deal's currency: the balance, or the change to give back. A payment
 * in a currency the deal holds no rate for counts once saved, at today's rate.
 */
const Balance = ({
  currency,
  total,
  paid,
}: {
  currency: string;
  total: DealMoney;
  paid: DealMoney;
}) => {
  const { t } = useTranslation('sales');
  const money = useMoney();
  const balance = total.base - paid.base;

  return (
    <div className="flex flex-col gap-0.5 text-sm">
      {balance > 0 && (
        <span>
          {t('balance', 'Balance')}{' '}
          <span className="font-semibold tabular-nums text-warning-text">
            {money(balance, currency)}
          </span>
        </span>
      )}
      {balance < 0 && (
        <span>
          {t('change-due', 'Change')}{' '}
          <span className="font-semibold tabular-nums">{money(-balance, currency)}</span>
        </span>
      )}
      {balance === 0 && (
        <span className="font-medium text-success">{t('paid-in-full', 'Paid in full')}</span>
      )}
      {[...paid.uncounted].map(([other, amount]) => (
        <span key={other} className="text-xs text-muted-foreground">
          {t('counts-when-saved', '{{amount}} counts at today’s rate once saved', {
            amount: money(amount, other),
          })}
        </span>
      ))}
    </div>
  );
};

/** What the API would refuse, said before Confirm. */
const Problems = ({ problems }: { problems: PayDraft['problems'] }) => {
  const { t } = useTranslation('sales');

  return (
    <>
      {problems.twice.map((title) => (
        <p key={`twice-${title}`} className="text-xs text-destructive">
          {t('pay-twice', '{{name}} is paid twice in one currency', { name: title })}
        </p>
      ))}
      {problems.alone.map((title) => (
        <p key={`alone-${title}`} className="text-xs text-destructive">
          {t('pay-alone-problem', '{{name}} pays alone: take the other payments off', {
            name: title,
          })}
        </p>
      ))}
      {problems.code.map((title) => (
        <p key={`code-${title}`} className="text-xs text-destructive">
          {t('pay-code-problem', '{{name}} needs the customer’s code', { name: title })}
        </p>
      ))}
    </>
  );
};

/** Cancel (Esc), pay the rest and finish, Confirm (Enter). */
const PayActions = ({
  pay,
  blocked,
  onClose,
}: {
  pay: PayDraft;
  blocked: boolean;
  onClose: () => void;
}) => {
  const { t } = useTranslation('sales');

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="ghost" onClick={onClose}>
        {t('cancel', 'Cancel')}
        <Kbd>Esc</Kbd>
      </Button>
      <Button
        type="button"
        variant="outline"
        disabled={blocked || pay.saving}
        onClick={pay.payRest}
      >
        {t('pay-rest', 'Pay the rest and finish')}
      </Button>
      <Button type="submit" disabled={blocked || pay.saving}>
        {t('confirm', 'Confirm')}
        <IconCornerDownLeft />
      </Button>
    </div>
  );
};

/**
 * What Pay opens under the totals: a card per way to pay (number keys 1–9), a row per payment
 * typed, the online invoices, and what is left. Nothing is saved until Confirm.
 */
export const PayArea = ({
  deal,
  types,
  onClose,
}: {
  deal: DealDetail;
  types: PaymentType[];
  onClose: () => void;
}) => {
  const { t } = useTranslation('sales');
  const pay = usePayDraft(deal, types, onClose);
  const [shown, setShown] = useState<string | null>(null);
  const offered = payTypesOf(types, t('cash', 'Cash'));
  const byType = new Map(offered.map((payment) => [payment.type, payment]));

  const multi =
    deal.lines.some((line) => line.currency !== deal.currency) ||
    pay.rows.some((row) => row.currency !== deal.currency);

  const blocked = Object.values(pay.problems).some((titles) => titles.length > 0);

  const onEscape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;

    event.preventDefault();
    onClose();
  };

  usePageHotkey('escape', onClose);
  // Enter confirms, except on a focused button, whose Enter presses it.
  usePageHotkey('enter', pay.confirm, {
    when: () => !blocked && !(document.activeElement instanceof HTMLButtonElement),
  });

  return (
    <form
      aria-label={t('payment', 'Payment')}
      className="flex flex-col gap-3 border-t px-3 py-3"
      onSubmit={(event) => {
        event.preventDefault();

        if (!blocked) pay.confirm();
      }}
    >
      <PayCards deal={deal} types={offered} isPressed={pay.isPressed} onToggle={pay.toggle} />
      {pay.rows.map((row) => (
        <PayRowLine
          key={row.key}
          row={row}
          payment={byType.get(row.type)}
          pay={pay}
          multi={multi}
          onEscape={onEscape}
        />
      ))}
      {pay.invoices.flatMap((draft) => {
        const payment = byType.get(draft.type);

        return payment
          ? [
              <OnlineRow
                key={draft.type}
                deal={deal}
                payment={payment}
                text={draft.text}
                onText={(text) => pay.setInvoiceText(draft.type, text)}
                onRemove={() => pay.dropInvoice(draft.type)}
                onCreated={(invoiceId) => {
                  pay.dropInvoice(draft.type);
                  setShown(invoiceId);
                }}
              />,
            ]
          : [];
      })}
      <DealInvoices deal={deal} types={offered} shown={shown} onShow={setShown} />
      <Problems problems={pay.problems} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Balance currency={deal.currency} total={pay.total} paid={pay.paid} />
        <PayActions pay={pay} blocked={blocked} onClose={onClose} />
      </div>
    </form>
  );
};
