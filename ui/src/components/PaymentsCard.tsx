import { useMutation, useQuery } from '@tanstack/react-query';
import { IconArrowDown, IconArrowUp } from '@tabler/icons-react';
import { Badge, Button, Checkbox, Label, Select, toast } from 'erxes-ui';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { paths } from '~/layout/paths.ts';
import type { PaymentOptions } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { SettingsSection } from './SettingsPage.tsx';
import { ErrorState, Loading } from './States.tsx';

/** What a seller (a POS, a pipeline) is paid through: core's gateways in order, its eBarimt config. */
export interface PaymentChoice {
  gatewayIds: string[];
  /** Null: the organisation's default config. */
  ebarimtId: string | null;
}

type Gateway = PaymentOptions['gateways'][number];

const DEFAULT = 'default';

const linkClass = 'text-sm text-primary-text underline-offset-4 hover:underline';

/** Moves the id at `from` one place up (-1) or down (1) in the saved order. */
const moved = (ids: string[], from: number, by: -1 | 1) => {
  const next = [...ids];
  const [id] = next.splice(from, 1);

  if (id) next.splice(from + by, 0, id);

  return next;
};

/**
 * A gateway's row: ticked or not, its name and the service payers know it as; a ticked one shows
 * its place in the seller's order and moves up or down in it.
 */
const GatewayRow = ({
  gateway,
  place,
  count,
  disabled,
  onToggle,
  onMove,
}: {
  gateway: Gateway;
  /** Its index in the saved order; -1 while not ticked. */
  place: number;
  count: number;
  disabled: boolean;
  onToggle: () => void;
  onMove: (by: -1 | 1) => void;
}) => {
  const { t } = useTranslation('sales');
  const name = gateway.name;

  return (
    <li className="flex min-h-11 items-center gap-2 px-3 py-1.5 text-sm">
      <Checkbox
        checked={place >= 0}
        disabled={disabled}
        aria-label={name}
        onCheckedChange={onToggle}
      />
      <span className="min-w-0 truncate">{name}</span>
      <span className="text-xs text-muted-foreground">{gateway.integrationName}</span>
      {place >= 0 && (
        <span className="ml-auto flex items-center gap-1">
          <Badge variant="secondary" size="sm">
            <span aria-hidden="true">{place + 1}</span>
            <span className="sr-only">
              {t('payments-place', 'Shown {{place}} of {{count}}', { place: place + 1, count })}
            </span>
          </Badge>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={disabled || place === 0}
            aria-label={t('move-up', 'Move {{name}} up', { name })}
            onClick={() => onMove(-1)}
          >
            <IconArrowUp />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={disabled || place === count - 1}
            aria-label={t('move-down', 'Move {{name}} down', { name })}
            onClick={() => onMove(1)}
          >
            <IconArrowDown />
          </Button>
        </span>
      )}
    </li>
  );
};

/**
 * Core's gateways in core's order, which ticking never changes, so a quick clicker never hits a
 * row that moved. Ticked ones carry their place in the seller's order (first: shown first); a
 * newly ticked one goes last, and only the arrows change the order.
 */
const Gateways = ({
  gateways,
  picked,
  disabled,
  onChange,
}: {
  gateways: Gateway[];
  picked: string[];
  disabled: boolean;
  onChange: (next: string[]) => void;
}) => {
  const { t } = useTranslation('sales');
  // Ids core no longer has are dropped from the order.
  const ids = picked.filter((id) => gateways.some((gateway) => gateway.id === id));

  if (!gateways.length) {
    return (
      <p className="text-sm text-muted-foreground">
        {t(
          'payments-no-gateways',
          'No payment accounts yet. Connect one in Settings › Integrations.',
        )}
      </p>
    );
  }

  const toggle = (id: string) =>
    onChange(ids.includes(id) ? ids.filter((each) => each !== id) : [...ids, id]);

  return (
    <div className="flex flex-col gap-2">
      <ul
        aria-label={t('payment-accounts', 'Payment accounts')}
        className="flex flex-col divide-y rounded-lg border"
      >
        {gateways.map((gateway) => {
          const place = ids.indexOf(gateway.id);

          return (
            <GatewayRow
              key={gateway.id}
              gateway={gateway}
              place={place}
              count={ids.length}
              disabled={disabled}
              onToggle={() => toggle(gateway.id)}
              onMove={(by) => onChange(moved(ids, place, by))}
            />
          );
        })}
      </ul>
      {!ids.length && (
        <p className="text-xs text-accent-foreground">
          {t('payments-none-picked', 'None picked: the organisation’s default gateway.')}
        </p>
      )}
    </div>
  );
};

/** One eBarimt config, or the organisation's default; a turned-off one says no receipt goes out. */
const Ebarimt = ({
  configs,
  value,
  disabled,
  onChange,
}: {
  configs: PaymentOptions['ebarimtConfigs'];
  value: string | null;
  disabled: boolean;
  onChange: (next: string | null) => void;
}) => {
  const { t } = useTranslation('sales');
  const labelId = useId();
  const chosen = configs.find((config) => config.id === value);

  if (!configs.length) {
    return (
      <p className="text-sm text-muted-foreground">
        {t('payments-no-ebarimt', 'No eBarimt config yet. Add one in Settings › eBarimt.')}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Label id={labelId}>{t('ebarimt', 'eBarimt')}</Label>
      <Select
        value={chosen ? chosen.id : DEFAULT}
        disabled={disabled}
        onValueChange={(next) => onChange(next === DEFAULT ? null : next)}
      >
        <Select.Trigger aria-labelledby={labelId} className="sm:max-w-sm">
          <Select.Value />
        </Select.Trigger>
        <Select.Content>
          <Select.Item value={DEFAULT}>{t('org-default', 'Organisation default')}</Select.Item>
          {configs.map((config) => (
            <Select.Item key={config.id} value={config.id}>
              {config.name}
            </Select.Item>
          ))}
        </Select.Content>
      </Select>
      {chosen?.status === 'disabled' && (
        <p className="text-xs text-destructive">
          {t('ebarimt-config-off', 'This eBarimt config is turned off: no receipts are issued.')}
        </p>
      )}
    </div>
  );
};

/**
 * The Payments card, the same on every seller: the gateways it offers in order and the eBarimt
 * config its receipts come from. A change shows at once and saves at once; saves of one seller
 * run one after another (`scope`), so quick clicks land in order.
 */
export const PaymentsCard = ({
  saved,
  scope,
  canChange,
  save,
  onSaved,
}: {
  saved: PaymentChoice;
  /** Names the seller: `pos-payments:<id>`. */
  scope: string;
  canChange: boolean;
  save: (choice: PaymentChoice) => Promise<unknown>;
  /** Brings the page's own data up to date once a save went through. */
  onSaved: (choice: PaymentChoice) => Promise<unknown>;
}) => {
  const { t } = useTranslation('sales');
  const options = useQuery(orpc.payments.options.queryOptions());
  const [choice, setChoice] = useState(saved);
  // The last choice the API took: a refused save goes back to it.
  const confirmed = useRef(saved);

  const mutation = useMutation({
    mutationFn: save,
    scope: { id: scope },
    onSuccess: async (_saved, next) => {
      confirmed.current = next;
      await onSaved(next);
    },
    onError: (error) => {
      setChoice(confirmed.current);
      toast({
        variant: 'destructive',
        title: t('save-failed', 'Could not save'),
        description: error.message,
      });
    },
  });

  const change = (next: PaymentChoice) => {
    setChoice(next);
    mutation.mutate(next);
  };

  return (
    <SettingsSection
      title={t('payments-card', 'Payments')}
      description={t(
        'payments-card-hint',
        'How customers pay here and which eBarimt config issues the receipts.',
      )}
    >
      {options.isPending && <Loading />}
      {options.error && <ErrorState error={options.error} retry={() => void options.refetch()} />}
      {options.data && (
        <>
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-medium">{t('payment-accounts', 'Payment accounts')}</h3>
              <Link to={paths.coreIntegrations} className={linkClass}>
                {t('manage-integrations', 'Manage in Settings › Integrations')}
              </Link>
            </div>
            <Gateways
              gateways={options.data.gateways}
              picked={choice.gatewayIds}
              disabled={!canChange}
              onChange={(gatewayIds) => change({ ...choice, gatewayIds })}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Ebarimt
              configs={options.data.ebarimtConfigs}
              value={choice.ebarimtId}
              disabled={!canChange}
              onChange={(ebarimtId) => change({ ...choice, ebarimtId })}
            />
            <Link to={paths.coreEbarimt} className={linkClass}>
              {t('manage-ebarimt', 'Manage in Settings › eBarimt')}
            </Link>
          </div>
        </>
      )}
    </SettingsSection>
  );
};
