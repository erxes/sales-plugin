import { IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, type TRelationTabProps, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RecordRow, RecordRows } from '~/components/RecordRows.tsx';
import { useDates, useMoney } from '~/lib/format.ts';
import { useMe } from '~/lib/me.ts';
import { orpc } from '~/orpc.ts';
import { DEAL_TYPE } from '@/deals/record/dealRecord.ts';
import { OrderRows } from '@/pos/record/OrderRows.tsx';
import { addSalesStyles } from '~/pluginStyles.ts';

addSalesStyles();

/** The latest deals a tab shows; the deals page has the rest. */
const LIMIT = 30;

const hasContacts = ({ customerIds, companyIds }: TRelationTabProps) =>
  customerIds.length > 0 || companyIds.length > 0;

/**
 * "Deals" on a customer, a company or another plugin's record: the deals of its customers and
 * companies, across pipelines. A deal opens on top in the same panel; Add starts one for them.
 */
export const DealsTab = (props: TRelationTabProps) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const money = useMoney();
  const dates = useDates();
  const { open, openNew } = useOpenRecord();
  const { customerIds, companyIds } = props;
  const allowed = me.sees('deal.view');

  const deals = useQuery({
    ...orpc.deals.list.queryOptions({ input: { customerIds, companyIds, limit: LIMIT } }),
    enabled: allowed && hasContacts(props),
  });

  const items = deals.data?.items ?? [];

  return (
    <div className="flex flex-col gap-1 p-1">
      <RecordRows
        denied={
          !me.loading && !allowed
            ? t('no-deal-access', 'You don’t have access to deals.')
            : undefined
        }
        loading={me.loading || (hasContacts(props) && deals.isPending)}
        error={deals.error}
        empty={!items.length}
      >
        {items.map((deal) => (
          <RecordRow
            key={deal.id}
            onOpen={() => open({ contentType: DEAL_TYPE, contentId: deal.id })}
            name={deal.number ? `${deal.number} ${deal.name}` : deal.name}
            amount={deal.totalAmount ? money(deal.totalAmount, deal.currency) : ''}
            status={`${deal.pipelineName} · ${deal.stageName}`}
            date={dates.date(deal.closeDate)}
          />
        ))}
      </RecordRows>
      {me.can('deal.manage') && (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() =>
            openNew(DEAL_TYPE, {
              customerId: customerIds[0] ?? null,
              companyId: companyIds[0] ?? null,
            })
          }
        >
          <IconPlus />
          {t('add-deal', 'Add deal')}
        </Button>
      )}
    </div>
  );
};

/** "POS orders" on a customer, a company or another plugin's record: what they bought. */
export const PosOrdersTab = (props: TRelationTabProps) => (
  <div className="p-1">
    <OrderRows
      input={{ customerIds: props.customerIds, companyIds: props.companyIds }}
      enabled={hasContacts(props)}
    />
  </div>
);
