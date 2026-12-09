import {
  type Icon,
  IconBuildingBank,
  IconChevronRight,
  IconCoins,
  IconGift,
  IconQrcode,
  IconWallet,
} from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useSetAtom } from 'jotai';
import type { ReactNode } from 'react';
import { useActiveOrder } from '@/hooks/useActiveOrder';
import { useConfig } from '@/hooks/useConfig';
import { OFFLINE_HINT, useOnline } from '@/hooks/useSyncStatus';
import { currentPaymentTypeAtom } from '@/store/ui.store';
import { GATEWAY_PREFIX, isBank, paymentLabel } from './labels';
import { usePointsLimit } from './usePointsLimit';

const Term = ({
  icon: TermIcon,
  title,
  hint,
  type,
  disabled,
}: {
  icon: Icon;
  title: string;
  hint?: string;
  type: string;
  disabled: boolean;
}) => {
  const setType = useSetAtom(currentPaymentTypeAtom);

  return (
    <Button
      variant="outline"
      size="lg"
      className="h-auto w-full justify-between"
      onClick={() => setType(type)}
      disabled={disabled}
    >
      <span className="flex min-w-0 items-center gap-3 py-1.5">
        <span className="flex size-10 flex-none items-center justify-center rounded-md bg-primary/10 text-primary-text">
          <TermIcon className="size-5" />
        </span>
        <span className="min-w-0 text-left">
          <span className="block truncate">{title}</span>
          {hint && (
            <span className="block truncate text-xs font-normal text-muted-foreground">{hint}</span>
          )}
        </span>
      </span>
      <IconChevronRight className="text-muted-foreground" />
    </Button>
  );
};

const PointsTerm = ({ title, type }: { title: string; type: string }) => {
  const { maxAmount, hint } = usePointsLimit(type);

  return <Term icon={IconGift} title={title} hint={hint} type={type} disabled={maxAmount <= 0} />;
};

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <>
    <p className="pb-2 pt-6 text-xs font-medium uppercase tracking-wide text-muted-foreground">
      {title}
    </p>
    <div className="grid grid-cols-2 gap-3">{children}</div>
  </>
);

export const SelectPaymentType = () => {
  const { config } = useConfig();
  const { unpaid } = useActiveOrder();
  const online = useOnline();
  const types = config.pos.paymentTypes.filter((one) => one.type && !one.programId);
  const programs = config.pos.paymentTypes.filter((one) => one.programId);

  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Term icon={IconWallet} title="Бэлнээр" type="cash" disabled={unpaid <= 0} />
        {types.map((one) => (
          <Term
            icon={isBank(one.type) ? IconBuildingBank : IconCoins}
            title={paymentLabel(config, one.type)}
            type={one.type}
            key={one.type}
            disabled={unpaid <= 0}
          />
        ))}
      </div>
      {programs.length > 0 && (
        <Group title="Оноогоор · интернэт шаардлагатай">
          {programs.map((one) => (
            <PointsTerm key={one.type} title={one.title || one.type} type={one.type} />
          ))}
        </Group>
      )}
      {config.paymentGateways.length > 0 && (
        <Group title="Онлайн төлбөр · интернэт шаардлагатай">
          {config.paymentGateways.map((gateway) => (
            <Term
              icon={IconQrcode}
              title={gateway.name}
              hint={online ? 'QR код уншуулна' : OFFLINE_HINT}
              type={`${GATEWAY_PREFIX}${gateway.id}`}
              key={gateway.id}
              disabled={unpaid <= 0 || !online}
            />
          ))}
        </Group>
      )}
    </>
  );
};
