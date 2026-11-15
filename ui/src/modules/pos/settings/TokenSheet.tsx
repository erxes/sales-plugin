import { IconCopy } from '@tabler/icons-react';
import { Button, Input, Label, Sheet, toast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

/**
 * A new client token in the side panel, shown this once: erxes keeps only its
 * hash. The token is a secret, so it stays in memory, never in the address.
 */
export const TokenSheet = ({ token, onClose }: { token: string; onClose: () => void }) => {
  const { t } = useTranslation('sales');

  const copy = () =>
    void navigator.clipboard.writeText(token).then(
      () => toast({ title: t('token-copied', 'Token copied') }),
      () =>
        toast({
          variant: 'destructive',
          title: t('copy-failed', 'Could not copy; select the token and copy it'),
        }),
    );

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <Sheet.View size="lg">
        <Sheet.Header>
          <Sheet.Title>{t('client-token', 'Client token')}</Sheet.Title>
          <Sheet.Description>
            {t(
              'client-token-once',
              'Enter this token in the POS app. It is shown only now; issue a new one if it is lost.',
            )}
          </Sheet.Description>
          <Sheet.Close />
        </Sheet.Header>
        <Sheet.Content className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="pos-client-token">{t('client-token', 'Client token')}</Label>
            <span className="flex gap-1">
              <Input
                id="pos-client-token"
                readOnly
                value={token}
                onFocus={(event) => event.target.select()}
              />
              <Button variant="outline" onClick={copy}>
                <IconCopy />
                {t('copy', 'Copy')}
              </Button>
            </span>
          </div>
        </Sheet.Content>
        <Sheet.Footer className="flex items-center justify-end">
          <Button onClick={onClose}>{t('done', 'Done')}</Button>
        </Sheet.Footer>
      </Sheet.View>
    </Sheet>
  );
};
