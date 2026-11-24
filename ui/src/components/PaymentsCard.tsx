import { useMutation, useQuery } from '@tanstack/react-query';
import { Checkbox, Label, Select, toast } from 'erxes-ui';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { paths } from '~/layout/paths.ts';
import type { PaymentOptions } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { SettingsSection } from './SettingsPage.tsx';
import { SortableList, SortableRow } from './SortableList.tsx';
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

/** A gateway's row: ticked or not, its name and the service payers know it as. */
const GatewayRow = ({
  gateway,
  checked,
  disabled,
  onToggle,
}: {
  gateway: Gateway;
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
}) => (
  <span className="flex min-w-0 flex-1 items-center gap-2 py-1 text-sm">
    <Checkbox
      checked={checked}
      disabled={disabled}
      aria-label={gateway.name}
      onCheckedChange={onToggle}
    />
    <span className="min-w-0 truncate">{gateway.name}</span>
    <span className="text-xs text-muted-foreground">{gateway.integrationName}</span>
  </span>
);

/** The gateways the seller offers, ticked ones first in its order, which a drag changes. */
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
  const byId = new Map(gateways.map((gateway) => [gateway.id, gateway]));
  const own = picked.flatMap((id) => byId.get(id) ?? []);
  const others = gateways.filter((gateway) => !picked.includes(gateway.id));
  const ids = own.map((gateway) => gateway.id);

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
      {own.length > 0 && (
        <SortableList
          ids={ids}
          nameAt={(index) => own[index]?.name ?? ''}
          onMove={(from, to) => {
            const next = [...ids];
            const [moved] = next.splice(from, 1);

            if (moved) next.splice(to, 0, moved);

            onChange(next);
          }}
        >
          {own.map((gateway) => (
            <SortableRow
              key={gateway.id}
              id={gateway.id}
              label={t('move-named', 'Move {{name}}', { name: gateway.name })}
            >
              <GatewayRow
                gateway={gateway}
                checked
                disabled={disabled}
                onToggle={() => toggle(gateway.id)}
              />
            </SortableRow>
          ))}
        </SortableList>
      )}
      {others.length > 0 && (
        <div className="flex flex-col divide-y rounded-lg border">
          {others.map((gateway) => (
            <div key={gateway.id} className="flex px-3 py-2">
              <GatewayRow
                gateway={gateway}
                checked={false}
                disabled={disabled}
                onToggle={() => toggle(gateway.id)}
              />
            </div>
          ))}
        </div>
      )}
      {!own.length && (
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
