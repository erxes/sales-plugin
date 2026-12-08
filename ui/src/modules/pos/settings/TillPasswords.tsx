import { memberQueries } from '@erxes/core-contract/client';
import { IconLock } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Badge, Button, Input, Label, MemberInline, Sheet } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { orpc } from '~/orpc.ts';

const MIN_LENGTH = 8;

/** Sets one member's till password in the side panel. */
const PasswordSheet = ({ userId, onClose }: { userId: string; onClose: () => void }) => {
  const { t } = useTranslation('sales');
  const [password, setPassword] = useState('');

  const set = useMutation(
    orpc.posPasswords.set.mutationOptions(useMutationHandlers([orpc.posPasswords.key()])),
  );

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <Sheet.View size="lg">
        <Sheet.Header>
          <Sheet.Title>{t('till-password', 'Till password')}</Sheet.Title>
          <Sheet.Description>
            <MemberInline memberId={userId} members={memberQueries} size="xs" />
          </Sheet.Description>
          <Sheet.Close />
        </Sheet.Header>
        <Sheet.Content className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="till-password">{t('password', 'Password')}</Label>
            <Input
              id="till-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <p className="text-muted-foreground text-sm">
              {t(
                'till-password-hint',
                'At least 8 characters. Tills take it on their next config sync.',
              )}
            </p>
          </div>
        </Sheet.Content>
        <Sheet.Footer className="flex items-center justify-end">
          <Button
            disabled={password.length < MIN_LENGTH || set.isPending}
            onClick={() => set.mutate({ userId, password }, { onSuccess: onClose })}
          >
            {t('save', 'Save')}
          </Button>
        </Sheet.Footer>
      </Sheet.View>
    </Sheet>
  );
};

/**
 * The passwords the POS's admins and cashiers sign in to the till with. The till checks them
 * itself, so a cashier can sign in while the shop is offline.
 */
export const TillPasswords = ({ userIds }: { userIds: string[] }) => {
  const { t } = useTranslation('sales');
  const [editing, setEditing] = useState<string | null>(null);
  const passwords = useQuery(orpc.posPasswords.list.queryOptions({ input: { userIds } }));
  const withPassword = new Set(passwords.data?.map((row) => row.userId));

  return (
    <SettingsSection
      title={t('till-passwords', 'Till passwords')}
      description={t(
        'till-passwords-hint',
        'Admins and cashiers sign in to the till with their email and this password.',
      )}
    >
      {userIds.length === 0 && (
        <p className="text-muted-foreground text-sm">
          {t(
            'till-passwords-none',
            'Add admins or cashiers under General, then save, to set theirs.',
          )}
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {userIds.map((userId) => (
          <li key={userId} className="flex items-center justify-between gap-2">
            {/* MemberInline is an avatar and a name side by side: kept together at the start. */}
            <span className="flex min-w-0 items-center gap-2">
              <MemberInline memberId={userId} members={memberQueries} size="sm" />
            </span>
            <span className="flex items-center gap-2">
              <Badge variant={withPassword.has(userId) ? 'success' : 'secondary'}>
                {withPassword.has(userId) ? t('set', 'Set') : t('not-set', 'Not set')}
              </Badge>
              <Button variant="outline" size="sm" onClick={() => setEditing(userId)}>
                <IconLock className="size-4" />
                {t('set-password', 'Set password')}
              </Button>
            </span>
          </li>
        ))}
      </ul>
      {editing && <PasswordSheet userId={editing} onClose={() => setEditing(null)} />}
    </SettingsSection>
  );
};
