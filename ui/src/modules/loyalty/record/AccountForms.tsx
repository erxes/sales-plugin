import { IconLock, IconLockOpen, IconMinus, IconPlus } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import {
  Button,
  Input,
  Label,
  PanelSection,
  Select,
  Spinner,
  Textarea,
  useConfirm,
} from 'erxes-ui';
import { type ReactNode, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDates } from '~/lib/format.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { nameOf, useMembers } from '~/lib/people.ts';
import type { LoyaltyAccount, LoyaltyWallet } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { useWallets } from './accountRecord.ts';

/** Changing any account refetches every loyalty view: lists, panels, the relation tab. */
const useLoyaltyHandlers = (onDone?: () => void) =>
  useMutationHandlers([orpc.loyaltyAccounts.key(), orpc.loyaltyWallets.key()], onDone);

const Labelled = ({ label, children }: { label: string; children: (id: string) => ReactNode }) => {
  const id = useId();

  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      {children(id)}
    </div>
  );
};

type Draft = { walletId: string; points: string; description: string };

const BLANK: Draft = { walletId: '', points: '', description: '' };

/** The wallet, how many points and why. */
const AdjustFields = ({
  wallets,
  draft,
  onChange,
}: {
  wallets: LoyaltyWallet[];
  draft: Draft;
  onChange: (patch: Partial<Draft>) => void;
}) => {
  const { t } = useTranslation('sales');

  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <Labelled label={t('wallet', 'Wallet')}>
          {(id) => (
            <Select
              value={draft.walletId}
              onValueChange={(value) => onChange({ walletId: value ?? '' })}
            >
              <Select.Trigger id={id} className="h-8">
                <Select.Value />
              </Select.Trigger>
              <Select.Content>
                {wallets.map((wallet) => (
                  <Select.Item key={wallet.id} value={wallet.id}>
                    {wallet.name}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select>
          )}
        </Labelled>
        <Labelled label={t('points', 'Points')}>
          {(id) => (
            <Input
              id={id}
              type="number"
              min={0}
              step="any"
              value={draft.points}
              onChange={(event) => onChange({ points: event.target.value })}
            />
          )}
        </Labelled>
      </div>
      <Labelled label={t('reason', 'Reason')}>
        {(id) => (
          <Input
            id={id}
            maxLength={500}
            value={draft.description}
            onChange={(event) => onChange({ description: event.target.value })}
          />
        )}
      </Labelled>
    </>
  );
};

/** Points given or taken by hand, with why; taking more than the balance holds is refused. */
export const AdjustSection = ({ account }: { account: LoyaltyAccount }) => {
  const { t } = useTranslation('sales');
  const me = useMe();

  const wallets = (useWallets().data ?? []).filter(
    (wallet) => wallet.ownerType === account.ownerType && !wallet.archivedAt,
  );

  const [draft, setDraft] = useState(BLANK);

  const adjust = useMutation(
    orpc.loyaltyAccounts.adjust.mutationOptions(
      useLoyaltyHandlers(() => setDraft((current) => ({ ...BLANK, walletId: current.walletId }))),
    ),
  );

  if (!me.can('loyalty_account.adjust') || account.status === 'closed' || !wallets.length) {
    return null;
  }

  const walletId = draft.walletId || (wallets[0]?.id ?? '');
  const amount = Number(draft.points);
  const ready = Boolean(walletId && amount > 0 && draft.description.trim()) && !adjust.isPending;

  const send = (sign: 1 | -1) =>
    adjust.mutate({
      ownerType: account.ownerType,
      ownerId: account.ownerId,
      walletId,
      points: sign * amount,
      description: draft.description.trim(),
    });

  return (
    <PanelSection title={t('give-or-take-points', 'Give or take points')}>
      <form
        className="flex flex-col gap-3 px-2 pb-2"
        onSubmit={(event) => {
          event.preventDefault();
          send(1);
        }}
      >
        <AdjustFields
          wallets={wallets}
          draft={{ ...draft, walletId }}
          onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
        />
        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={!ready}>
            {adjust.isPending ? <Spinner size="sm" /> : <IconPlus />}
            {t('give', 'Give')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={!ready}
            onClick={() => send(-1)}
          >
            <IconMinus />
            {t('take', 'Take')}
          </Button>
        </div>
      </form>
    </PanelSection>
  );
};

/** Who froze the account, when and why, and the way back. */
const Frozen = ({ account }: { account: LoyaltyAccount }) => {
  const { t } = useTranslation('sales');
  const { confirm } = useConfirm();
  const dates = useDates();
  const by = useMembers([account.frozenBy]).get(account.frozenBy ?? '');

  const unfreeze = useMutation(orpc.loyaltyAccounts.unfreeze.mutationOptions(useLoyaltyHandlers()));

  return (
    <div className="flex flex-col gap-2 px-2 pb-2 text-xs">
      <p>
        {t('frozen-by', 'Frozen on {{date}} by {{name}}: {{reason}}', {
          date: dates.dateTime(account.frozenAt),
          name: nameOf(by) || '—',
          reason: account.frozenReason ?? '',
        })}
      </p>
      <Button
        size="sm"
        variant="secondary"
        className="self-start"
        disabled={unfreeze.isPending}
        onClick={() =>
          void confirm({
            message: t('unfreeze-confirm', 'Unfreeze account {{number}}?', {
              number: account.number,
            }),
          }).then(() => unfreeze.mutate({ id: account.id }))
        }
      >
        <IconLockOpen />
        {t('unfreeze', 'Unfreeze')}
      </Button>
    </div>
  );
};

/** Freezing stops spending, and earning too where the wallet says so; it needs a reason. */
export const FreezeSection = ({ account }: { account: LoyaltyAccount }) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const [reason, setReason] = useState('');

  const freeze = useMutation(
    orpc.loyaltyAccounts.freeze.mutationOptions(useLoyaltyHandlers(() => setReason(''))),
  );

  if (!me.can('loyalty_account.freeze') || account.status === 'closed') return null;

  return (
    <PanelSection title={t('freeze', 'Freeze')}>
      {account.status === 'frozen' ? (
        <Frozen account={account} />
      ) : (
        <form
          className="flex flex-col gap-2 px-2 pb-2"
          onSubmit={(event) => {
            event.preventDefault();
            freeze.mutate({ id: account.id, reason: reason.trim() });
          }}
        >
          <Textarea
            aria-label={t('freeze-reason', 'Why freeze it')}
            placeholder={t('freeze-reason', 'Why freeze it')}
            rows={2}
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            className="self-start"
            disabled={!reason.trim() || freeze.isPending}
          >
            <IconLock />
            {t('freeze-account', 'Freeze account')}
          </Button>
        </form>
      )}
    </PanelSection>
  );
};
