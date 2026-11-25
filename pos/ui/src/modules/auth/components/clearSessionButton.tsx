import { useMutation } from '@tanstack/react-query';
import { Paintbrush } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { onError } from '@/components/ui/use-toast';
import { orpc } from '@/lib/orpc';
import { clearSession } from '../session';

export const ClearSessionButton = () => {
  const logout = useMutation(
    orpc.auth.logout.mutationOptions({
      onError: ({ message }) => onError(message),
      onSuccess: clearSession,
    }),
  );

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            loading={logout.isPending}
            iconOnly
            onClick={() => logout.mutate({})}
            aria-label="Сессийг цэвэрлээд дахин ачаалах"
            className="absolute bg-transparent border-none shadow-none right-4 top-4 text-muted-foreground hover:bg-gray-100 hover:text-foreground"
          >
            <Paintbrush className="w-4 h-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">Сессийг цэвэрлээд дахин ачаалах</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};
