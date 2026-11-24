import { IconX } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, buttonVariants, Input, Select, useMoney } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { DealDetail, DealGateways, DealInvoice, PaymentType } from '~/lib/types.ts';
import { client, orpc } from '~/orpc.ts';
import { amountOf } from './payDraft.ts';

const POLL = 5000;

const useStatusLabels = () => {
  const { t } = useTranslation('sales');

  return {
    pending: t('invoice-pending', 'Waiting'),
    paid: t('invoice-paid', 'Paid'),
    cancelled: t('invoice-cancelled', 'Cancelled'),
    expired: t('invoice-expired', 'Expired'),
    refunded: t('invoice-refunded', 'Refunded'),
    failed: t('invoice-failed', 'Failed'),
  } satisfies Record<DealInvoice['status'], string>;
};

const ORG_DEFAULT = 'default';

/**
 * Which of the pipeline's gateways the invoice goes through, when it has more than one to offer:
 * its first by default, or the organisation's default when it picked none.
 */
const GatewayPick = ({
  offered,
  value,
  onChange,
}: {
  offered: DealGateways;
  value: string | undefined;
  onChange: (next: string | undefined) => void;
}) => {
  const { t } = useTranslation('sales');

  return (
    <Select
      value={value ?? ORG_DEFAULT}
      onValueChange={(next) => onChange(next === ORG_DEFAULT ? undefined : (next ?? undefined))}
    >
      <Select.Trigger aria-label={t('payment-account', 'Payment account')} className="w-40">
        <Select.Value />
      </Select.Trigger>
      <Select.Content>
        {!offered.own && (
          <Select.Item value={ORG_DEFAULT}>{t('org-default', 'Organisation default')}</Select.Item>
        )}
        {offered.gateways.map((gateway) => (
          <Select.Item key={gateway.id} value={gateway.id}>
            {gateway.name}
          </Select.Item>
        ))}
      </Select.Content>
    </Select>
  );
};

/**
 * An online payment type being paid: the amount, and Create invoice, which asks core's payment
 * gateway for an invoice the customer pays by QR or bank app.
 */
export const OnlineRow = ({
  deal,
  payment,
  text,
  onText,
  onRemove,
  onCreated,
}: {
  deal: DealDetail;
  payment: PaymentType;
  text: string;
  onText: (text: string) => void;
  onRemove: () => void;
  onCreated: (invoiceId: string) => void;
}) => {
  const { t } = useTranslation('sales');
  const amount = amountOf({ currency: deal.currency, text });

  const create = useMutation(
    orpc.dealInvoices.create.mutationOptions(useMutationHandlers([orpc.dealInvoices.key()])),
  );

  const offered = useQuery(orpc.dealInvoices.gateways.queryOptions({ input: { dealId: deal.id } }));
  const [picked, setPicked] = useState<string | undefined>();
  // The pipeline's own gateways start on its first; with none of its own, on core's default.
  const gatewayId = picked ?? (offered.data?.own ? offered.data.gateways[0]?.id : undefined);

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2">
      <span className="min-w-0 flex-1 truncate text-sm font-medium">{payment.title}</span>
      {offered.data && offered.data.gateways.length > 1 && (
        <GatewayPick offered={offered.data} value={gatewayId} onChange={setPicked} />
      )}
      <Input
        inputMode="decimal"
        className="w-36 text-right"
        aria-label={t('amount-of', 'Amount of {{name}}', { name: payment.title })}
        value={text}
        onChange={(event) => onText(event.target.value)}
      />
      <Button
        type="button"
        disabled={amount === 0 || create.isPending}
        onClick={() =>
          create.mutate(
            { dealId: deal.id, paymentType: payment.type, amount, gatewayId },
            { onSuccess: (invoice) => onCreated(invoice.id) },
          )
        }
      >
        {t('create-invoice', 'Create invoice')}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t('remove-payment', 'Remove {{name}}', { name: payment.title })}
        onClick={onRemove}
      >
        <IconX />
      </Button>
    </div>
  );
};

/**
 * How to pay a waiting invoice: its QR, its payment page and the bank apps' links. It asks core
 * every few seconds until the invoice is paid or ends; then the deal shows what it paid.
 */
const InvoicePayment = ({ id }: { id: string }) => {
  const { t } = useTranslation('sales');
  const queryClient = useQueryClient();

  const invoice = useQuery({
    queryKey: orpc.dealInvoices.get.queryKey({ input: { id } }),
    queryFn: async () => {
      const answer = await client.dealInvoices.get({ id });

      if (answer.status !== 'pending') {
        await Promise.all(
          [orpc.deals.key(), orpc.dealInvoices.list.key(), orpc.stages.key()].map((queryKey) =>
            queryClient.invalidateQueries({ queryKey }),
          ),
        );
      }

      return answer;
    },
    refetchInterval: (query) => (query.state.data?.status === 'pending' ? POLL : false),
  });

  const payment = invoice.data?.payment;

  if (!payment) return null;

  return (
    <div className="flex flex-wrap items-start gap-3 border-t px-3 py-3">
      {payment.qrImage && (
        <img
          src={payment.qrImage}
          alt={t('invoice-qr', 'QR code to pay the invoice')}
          className="size-40 rounded-md border"
        />
      )}
      <div className="flex min-w-0 flex-col items-start gap-2">
        {payment.shortUrl && (
          <a
            href={payment.shortUrl}
            target="_blank"
            rel="noreferrer"
            className={buttonVariants({ variant: 'outline' })}
          >
            {t('invoice-page', 'Open the payment page')}
          </a>
        )}
        {payment.links.map((link) => (
          <a
            key={link.link}
            href={link.link}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1.5 text-xs text-primary-text"
          >
            {link.logo && <img src={link.logo} alt="" className="size-4 rounded-sm" />}
            {link.name}
          </a>
        ))}
        <Button
          type="button"
          variant="outline"
          disabled={invoice.isFetching}
          onClick={() => void invoice.refetch()}
        >
          {t('invoice-check', 'Check payment')}
        </Button>
      </div>
    </div>
  );
};

/** The deal's online invoices, newest first; a waiting one opens how to pay it. */
export const DealInvoices = ({
  deal,
  types,
  shown,
  onShow,
}: {
  deal: DealDetail;
  types: PaymentType[];
  shown: string | null;
  onShow: (id: string | null) => void;
}) => {
  const { t } = useTranslation('sales');
  const money = useMoney();
  const statuses = useStatusLabels();
  const list = useQuery(orpc.dealInvoices.list.queryOptions({ input: { dealId: deal.id } }));
  const titleOf = (type: string) => types.find((payment) => payment.type === type)?.title ?? type;

  if (!list.data?.length) return null;

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-muted-foreground">
        {t('online-invoices', 'Online invoices')}
      </span>
      {list.data.map((invoice) => (
        <div key={invoice.id} className="flex flex-col rounded-md border">
          <div className="flex items-center gap-2 px-3 py-1.5 text-sm">
            <span className="min-w-0 flex-1 truncate">{titleOf(invoice.paymentType)}</span>
            <span className="tabular-nums">{money(invoice.amount, invoice.currency)}</span>
            <Badge variant={invoice.status === 'paid' ? 'success' : 'secondary'} size="sm">
              {statuses[invoice.status]}
            </Badge>
            {invoice.status === 'pending' && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onShow(shown === invoice.id ? null : invoice.id)}
              >
                {shown === invoice.id ? t('hide', 'Hide') : t('invoice-show', 'How to pay')}
              </Button>
            )}
          </div>
          {shown === invoice.id && <InvoicePayment id={invoice.id} />}
        </div>
      ))}
    </div>
  );
};
