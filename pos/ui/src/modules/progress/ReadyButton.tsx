import { IconCheck } from '@tabler/icons-react';
import { Button, Spinner } from 'erxes-ui';
import { useMarkReady } from './orderChange';

export const ReadyButton = ({ id }: { id: string }) => {
  const { markReady, isPending } = useMarkReady(id);

  return (
    <Button variant="outline" size="sm" disabled={isPending} onClick={markReady}>
      {isPending ? <Spinner size="sm" /> : <IconCheck aria-hidden />}
      Бэлэн
    </Button>
  );
};
