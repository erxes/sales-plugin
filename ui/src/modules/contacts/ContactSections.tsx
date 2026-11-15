import { IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { buttonVariants, Skeleton, type TRecordSectionProps } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { paths } from '~/layout/paths.ts';
import { useDates, useMoney } from '~/lib/format.ts';
import { useMe } from '~/lib/me.ts';
import { orpc } from '~/orpc.ts';
import { useOrderStatusLabels } from '@/pos/labels.ts';
import { addSalesStyles } from '~/pluginStyles.ts';

addSalesStyles();

/** The latest records a section shows; the plugin's pages have the rest. */
const LIMIT = 10;

const Note = ({ children }: { children: ReactNode }) => (
  <p className="px-2 py-1 text-xs text-muted-foreground">{children}</p>
);

const Rows = ({
  loading,
  error,
  empty,
  children,
}: {
  loading: boolean;
  error: Error | null;
  empty: boolean;
  children: ReactNode;
}) => {
  const { t } = useTranslation('sales');

  if (loading) return <Skeleton className="mx-2 h-8" />;

  if (error) return <Note>{error.message}</Note>;

  if (empty) return <Note>{t('none-yet', 'None yet')}</Note>;

  return <ul className="flex flex-col">{children}</ul>;
};

/** One record: its name and amount, then where it stands and when. */
const Row = ({
  to,
  name,
  amount,
  status,
  date,
}: {
  to: string;
  name: ReactNode;
  amount: string;
  status: string;
  date: string;
}) => (
  <li>
    <Link
      to={to}
      className="flex flex-col gap-0.5 rounded-sm px-2 py-1.5 text-xs hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex min-w-0 items-center gap-2">
        <span className="truncate font-medium">{name}</span>
        <span className="ml-auto flex-none tabular-nums">{amount}</span>
      </span>
      <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
        <span className="truncate">{status}</span>
        <span className="ml-auto flex-none">{date}</span>
      </span>
    </Link>
  </li>
);

const contactOf = ({ contentType, contentId }: TRecordSectionProps) =>
  contentType === 'core:customer'
    ? ({ key: 'customer', filter: { customerId: contentId } } as const)
    : ({ key: 'company', filter: { companyId: contentId } } as const);

/** "Deals" on a customer or company in core's panel: their latest deals, each opening in Sales. */
export const ContactDeals = (props: TRecordSectionProps) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const money = useMoney();
  const dates = useDates();
  const contact = contactOf(props);
  const allowed = me.sees('deal.view');

  const deals = useQuery({
    ...orpc.deals.list.queryOptions({ input: { ...contact.filter, limit: LIMIT } }),
    enabled: allowed,
  });

  if (!me.loading && !allowed) {
    return <Note>{t('no-deal-access', 'You don’t have access to deals.')}</Note>;
  }

  const items = deals.data?.items ?? [];

  return (
    <div className="flex flex-col gap-1">
      <Rows loading={me.loading || deals.isPending} error={deals.error} empty={!items.length}>
        {items.map((deal) => (
          <Row
            key={deal.id}
            to={paths.deal(deal.pipelineId, deal.id)}
            name={deal.number ? `${deal.number} ${deal.name}` : deal.name}
            amount={deal.totalAmount ? money(deal.totalAmount, deal.currency) : ''}
            status={`${deal.pipelineName} · ${deal.stageName}`}
            date={dates.date(deal.closeDate)}
          />
        ))}
      </Rows>
      {me.can('deal.manage') && (
        <Link
          to={paths.newDeal(contact.key, props.contentId)}
          className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'self-start' })}
        >
          <IconPlus />
          {t('add-deal', 'Add deal')}
        </Link>
      )}
    </div>
  );
};

/** "POS orders" on a customer or company in core's panel: what they bought at the tills. */
export const ContactOrders = (props: TRecordSectionProps) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const money = useMoney();
  const dates = useDates();
  const statuses = useOrderStatusLabels();
  const allowed = me.sees('pos_order.view');
  const buyerType = props.contentType === 'core:customer' ? 'customer' : 'company';

  const orders = useQuery({
    ...orpc.posOrders.list.queryOptions({
      input: { buyerType, buyerId: props.contentId, limit: LIMIT },
    }),
    enabled: allowed,
  });

  if (!me.loading && !allowed) {
    return <Note>{t('no-order-access', 'You don’t have access to POS orders.')}</Note>;
  }

  const items = orders.data?.items ?? [];

  return (
    <Rows loading={me.loading || orders.isPending} error={orders.error} empty={!items.length}>
      {items.map((order) => (
        <Row
          key={order.id}
          to={paths.posOrder(order.posId, order.id)}
          name={order.number}
          amount={money(order.totalAmount, order.currency)}
          status={`${order.posName} · ${statuses[order.status]}`}
          date={dates.date(order.paidAt ?? order.createdAt)}
        />
      ))}
    </Rows>
  );
};
