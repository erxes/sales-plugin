import { IconGiftCard, IconPlus, IconUserCircle } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import {
  Button,
  ListFilter,
  PageContainer,
  PageHeader,
  type TListFilterField,
  useListFilterParams,
  useOpenRecord,
  ViewBar,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { PageBreadcrumb } from '~/components/PageBreadcrumb.tsx';
import { EmptyState } from '~/components/States.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useMe } from '~/lib/me.ts';
import { orpc } from '~/orpc.ts';
import { OWNER_TYPES, useLoyaltyLabels } from '@/loyalty/labels.ts';
import { ExportVouchers } from './ExportVouchers.tsx';
import { useVoucherLabels, VOUCHER_SOURCES, VOUCHER_STATES, VOUCHER_TYPES } from './labels.ts';
import { VOUCHER_TYPE } from './record/voucherRecord.ts';
import { useVouchers, VouchersTable } from './VouchersTable.tsx';

/** Every field the vouchers narrow by; the API applies them (`api/src/modules/loyalty/vouchers`). */
const useVoucherFields = (): TListFilterField[] => {
  const { t } = useTranslation('sales');
  const labels = useVoucherLabels();
  const owners = useLoyaltyLabels();
  const campaigns = useQuery(orpc.voucherCampaigns.list.queryOptions({ input: { limit: 100 } }));

  return [
    {
      path: 'subject.campaignId',
      label: t('campaign', 'Campaign'),
      type: 'select',
      icon: FIELD_ICONS.labels,
      options: (campaigns.data?.items ?? []).map((campaign) => ({
        value: campaign.id,
        label: campaign.title,
      })),
    },
    {
      path: 'subject.state',
      label: t('status', 'Status'),
      type: 'select',
      icon: FIELD_ICONS.status,
      options: VOUCHER_STATES.map((value) => ({ value, label: labels.state[value] })),
    },
    {
      path: 'subject.voucherType',
      label: t('voucher-type', 'Voucher type'),
      type: 'select',
      icon: IconGiftCard,
      options: VOUCHER_TYPES.map((value) => ({ value, label: labels.type[value] })),
    },
    {
      path: 'subject.ownerType',
      label: t('owner-type', 'Owner type'),
      type: 'select',
      icon: IconUserCircle,
      options: OWNER_TYPES.map((value) => ({ value, label: owners.ownerType[value] })),
    },
    {
      path: 'subject.source',
      label: t('source', 'Source'),
      type: 'select',
      icon: FIELD_ICONS.source,
      options: VOUCHER_SOURCES.map((value) => ({ value, label: labels.source[value] })),
    },
    {
      path: 'subject.expiresAt',
      label: t('voucher-expires', 'Expires'),
      type: 'date',
      icon: FIELD_ICONS.closeDate,
    },
    {
      path: 'subject.createdAt',
      label: t('voucher-given', 'Given'),
      type: 'date',
      icon: FIELD_ICONS.date,
    },
    {
      path: 'subject.usedAt',
      label: t('voucher-used', 'Used'),
      type: 'date',
      icon: FIELD_ICONS.paid,
    },
  ];
};

/** "Give vouchers": a draft in core's side panel. */
const GiveButton = () => {
  const { t } = useTranslation('sales');
  const { openNew } = useOpenRecord();

  return (
    <Button onClick={() => openNew(VOUCHER_TYPE)}>
      <IconPlus />
      {t('voucher-give-vouchers', 'Give vouchers')}
    </Button>
  );
};

/**
 * `/sales/loyalty/vouchers`: every voucher given, whose it is and where it stands. Search takes
 * an owner's name, email or phone, as core finds them, or a campaign's title; a voucher opens in
 * core's side panel.
 */
export const VouchersPage = () => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const filters = useListFilterParams();
  const query = useVouchers(filters);
  const { open } = useOpenRecord();
  const canGive = me.can('voucher.issue');

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start variant="flush">
          <PageBreadcrumb
            items={[
              { label: t('loyalty', 'Loyalty'), icon: IconGiftCard },
              { label: t('vouchers', 'Vouchers') },
            ]}
          />
        </PageHeader.Start>
        <PageHeader.End>
          {me.sees('voucher.export') && <ExportVouchers filters={filters} />}
          {canGive && <GiveButton />}
        </PageHeader.End>
      </PageHeader>
      <ViewBar recordType={VOUCHER_TYPE} allLabel={t('voucher-all', 'All vouchers')}>
        <ListFilter
          id="sales-vouchers"
          recordType={VOUCHER_TYPE}
          fields={useVoucherFields()}
          totalCount={query.data?.pages[0]?.totalCount}
        />
      </ViewBar>
      <VouchersTable
        query={query}
        filtered={Boolean(filters.filter || filters.search)}
        onOpen={(id) => open({ contentType: VOUCHER_TYPE, contentId: id })}
        empty={
          <EmptyState
            icon={<IconGiftCard />}
            title={t('voucher-none', 'No vouchers yet')}
            description={t(
              'voucher-none-hint',
              'A voucher belongs to one customer, company or team member. Give them here, or let an assignment or an automation give them.',
            )}
            action={canGive && <GiveButton />}
          />
        }
      />
    </PageContainer>
  );
};
