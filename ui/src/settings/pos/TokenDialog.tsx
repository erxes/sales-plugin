import { IconCopy } from '@tabler/icons-react';
import { Button, Dialog, Input, toast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

/** A new client token, shown this once: erxes keeps only its hash. */
export const TokenDialog = ({ token, onClose }: { token: string; onClose: () => void }) => {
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
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Content className="max-w-lg">
        <Dialog.Header>
          <Dialog.Title>{t('client-token', 'Client token')}</Dialog.Title>
          <Dialog.Description>
            {t(
              'client-token-once',
              'Enter this token in the POS app. It is shown only now; issue a new one if it is lost.',
            )}
          </Dialog.Description>
        </Dialog.Header>
        <span className="flex gap-2">
          <Input
            readOnly
            aria-label={t('client-token', 'Client token')}
            value={token}
            className="font-mono text-xs"
            onFocus={(event) => event.target.select()}
          />
          <Button variant="outline" onClick={copy}>
            <IconCopy className="size-4" />
            {t('copy', 'Copy')}
          </Button>
        </span>
        <Dialog.Footer>
          <Button onClick={onClose}>{t('done', 'Done')}</Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog>
  );
};
