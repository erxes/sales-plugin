import {
  IconAlertTriangle,
  IconAward,
  IconCircleCheck,
  IconCircleDashed,
  IconLayoutDashboard,
  IconPlus,
  IconWallet,
} from '@tabler/icons-react';
import type { Client } from '@sales/api';
import { useQuery } from '@tanstack/react-query';
import { Badge, Button, PageContainer, PageHeader, ScrollArea, Spinner } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { PageBreadcrumb } from '~/components/PageBreadcrumb.tsx';
import { EmptyState, ErrorState } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { useMe } from '~/lib/me.ts';
import { orpc } from '~/orpc.ts';
import { useLoyaltyLabels, usePoints } from '@/loyalty/labels.ts';

type WalletOverview = Awaited<ReturnType<Client['loyaltyOverview']['get']>>['wallets'][number];

const STATE_ICONS = {
  done: <IconCircleCheck className="size-4 text-success" />,
  warn: <IconAlertTriangle className="size-4 text-warning" />,
  todo: <IconCircleDashed className="size-4 text-muted-foreground" />,
};

/** One part of a wallet's program: whether it is set up, what it does, and where to change it. */
const Step = ({
  state,
  title,
  text,
  to,
}: {
  state: keyof typeof STATE_ICONS;
  title: string;
  text: ReactNode;
  to: string;
}) => (
  <li className="flex items-start gap-3 py-2">
    <span className="mt-0.5 flex-none">{STATE_ICONS[state]}</span>
    <span className="flex min-w-0 flex-1 flex-col">
      <Link to={to} className="text-sm font-medium hover:underline">
        {title}
      </Link>
      <span className="text-sm text-muted-foreground">{text}</span>
    </span>
  </li>
);

const EarningStep = ({ wallet }: { wallet: WalletOverview }) => {
  const { t } = useTranslation('sales');
  const nowhere = wallet.campaigns.filter((campaign) => campaign.earnsNowhere);

  const titles = (campaigns: WalletOverview['campaigns']) =>
    campaigns.map((campaign) => campaign.title).join(', ');

  return (
    <Step
      state={!wallet.campaigns.length ? 'todo' : nowhere.length ? 'warn' : 'done'}
      title={t('overview-earning', 'Earning')}
      to={nowhere[0] ? paths.settingsScoreCampaign(nowhere[0].id) : paths.settingsScoreCampaigns}
      text={
        !wallet.campaigns.length
          ? t('overview-no-campaign', 'No active campaign earns into it.')
          : nowhere.length
            ? t('overview-earns-nowhere', '{{titles}}: no deal stage or POS earns it yet.', {
                titles: titles(nowhere),
              })
            : t('overview-earns-from', 'Earns from {{titles}}.', {
                titles: titles(wallet.campaigns),
              })
      }
    />
  );
};

const PayingStep = ({ wallet }: { wallet: WalletOverview }) => {
  const { t } = useTranslation('sales');

  return (
    <Step
      state={wallet.payments.length ? 'done' : 'todo'}
      title={t('pay-with-points', 'Pay with points')}
      to={paths.settingsBoards}
      text={
        wallet.payments.length
          ? t('overview-paid-at', '{{names}} take it as a payment.', {
              count: wallet.payments.length,
              names: wallet.payments.join(', '),
              defaultValue_one: '{{names}} takes it as a payment.',
            })
          : t(
              'overview-not-paid',
              'No pipeline or POS takes it as a payment yet. Add it to their payment types.',
            )
      }
    />
  );
};

const TiersStep = ({ wallet }: { wallet: WalletOverview }) => {
  const { t } = useTranslation('sales');
  const labels = useLoyaltyLabels();
  const setters = wallet.tierRules > 0 || wallet.tierPos.length > 0;

  const text = !wallet.tierCount
    ? t('overview-no-tiers', 'It has no tiers.')
    : wallet.tierMeasure
      ? t('overview-tiers-follow', 'Tiers follow {{measure}} over time.', {
          measure: labels.tierMeasure[wallet.tierMeasure].toLowerCase(),
        })
      : setters
        ? [
            wallet.tierRules > 0 &&
              t('overview-tier-rules', 'Deals set tiers by their amount ({{count}} rules).', {
                count: wallet.tierRules,
                defaultValue_one: 'Deals set tiers by their amount (1 rule).',
              }),
            wallet.tierPos.length > 0 &&
              t('overview-tier-pos', '{{names}} set tiers by the order’s amount.', {
                count: wallet.tierPos.length,
                names: wallet.tierPos.join(', '),
                defaultValue_one: '{{names}} sets tiers by the order’s amount.',
              }),
          ]
            .filter(Boolean)
            .join(' ')
        : t('overview-tiers-unset', 'Nothing sets its tiers yet.');

  return (
    <Step
      state={!wallet.tierCount || wallet.tierMeasure || setters ? 'done' : 'todo'}
      title={t('tiers', 'Tiers')}
      to={
        wallet.tierCount && !wallet.tierMeasure
          ? paths.settingsTierRules
          : paths.settingsLoyaltyWallet(wallet.id)
      }
      text={text}
    />
  );
};

const WalletCard = ({ wallet }: { wallet: WalletOverview }) => {
  const { t } = useTranslation('sales');
  const labels = useLoyaltyLabels();
  const points = usePoints();

  return (
    <section className="flex flex-col rounded-lg border bg-background p-4">
      <header className="flex flex-wrap items-center gap-2">
        <IconWallet className="size-4 text-muted-foreground" />
        <Link to={paths.settingsLoyaltyWallet(wallet.id)} className="font-semibold hover:underline">
          {wallet.name}
        </Link>
        <Badge variant="secondary">{labels.ownerType[wallet.ownerType]}</Badge>
        <span className="ml-auto text-sm text-muted-foreground">
          {t('overview-holdings', '{{members}} members hold {{points}} points', {
            count: wallet.members,
            members: points(wallet.members),
            points: points(wallet.held),
            defaultValue_one: '{{members}} member holds {{points}} points',
          })}
        </span>
      </header>
      <ul className="divide-y">
        <EarningStep wallet={wallet} />
        <PayingStep wallet={wallet} />
        <TiersStep wallet={wallet} />
      </ul>
    </section>
  );
};

/** `/sales/loyalty`: each wallet's program at a glance, and what's left to set up. */
export const OverviewPage = () => {
  const { t } = useTranslation('sales');
  const navigate = useNavigate();
  const canAddWallet = useMe().can('loyalty_wallet.manage');
  const overview = useQuery(orpc.loyaltyOverview.get.queryOptions());

  const body = overview.error ? (
    <ErrorState error={overview.error} retry={() => void overview.refetch()} />
  ) : !overview.data ? (
    <Spinner area="lg" />
  ) : !overview.data.wallets.length ? (
    <EmptyState
      icon={<IconWallet />}
      title={t('overview-start', 'Start with a wallet')}
      description={t(
        'overview-start-hint',
        'A wallet holds the points and tiers. Campaigns earn into it, and sales take it as a payment.',
      )}
      action={
        canAddWallet && (
          <Button onClick={() => void navigate(paths.settingsLoyaltyWallet('new'))}>
            <IconPlus />
            {t('add-wallet', 'Add wallet')}
          </Button>
        )
      }
    />
  ) : (
    <>
      {overview.data.wallets.map((wallet) => (
        <WalletCard key={wallet.id} wallet={wallet} />
      ))}
      <p className="flex flex-wrap gap-x-3 text-sm text-muted-foreground">
        <Link to={paths.settingsCouponCampaigns} className="hover:underline">
          {t('overview-coupons', '{{count}} coupon campaigns run.', {
            count: overview.data.activeCouponCampaigns,
            defaultValue_one: '{{count}} coupon campaign runs.',
          })}
        </Link>
        <Link to={paths.settingsVoucherCampaigns} className="hover:underline">
          {t('voucher-overview-campaigns', '{{count}} voucher campaigns run.', {
            count: overview.data.activeVoucherCampaigns,
            defaultValue_one: '{{count}} voucher campaign runs.',
          })}
        </Link>
      </p>
    </>
  );

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start variant="flush">
          <PageBreadcrumb
            items={[
              { label: t('loyalty', 'Loyalty'), icon: IconAward },
              { label: t('overview', 'Overview'), icon: IconLayoutDashboard },
            ]}
          />
        </PageHeader.Start>
      </PageHeader>
      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-6">{body}</div>
      </ScrollArea>
    </PageContainer>
  );
};
