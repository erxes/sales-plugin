import { useMutation } from '@tanstack/react-query';
import { getDefaultStore, useAtomValue } from 'jotai';
import { Loader2Icon, LogOutIcon, SettingsIcon } from 'lucide-react';
import { Link } from 'react-router';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { onError } from '@/components/ui/use-toast';
import { orpc } from '@/lib/orpc';
import { initialsOf } from '@/lib/utils';
import { configAtom, currentUserAtom, userLabelAtom } from '@/store/config.store';
import { sessionTokenAtom } from '@/store/session.store';

const itemClass =
  'flex h-7 cursor-pointer items-center gap-2 rounded-sm px-2 text-[13px] font-medium [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground';

/**
 * Who sells at this till, and which POS it is: what a manager checks at a glance. Its menu has
 * the settings and logout.
 */
export const TillUser = () => {
  const label = useAtomValue(userLabelAtom);
  const config = useAtomValue(configAtom);
  const email = useAtomValue(currentUserAtom)?.email;

  const logout = useMutation(
    orpc.auth.logout.mutationOptions({
      onSuccess: () => {
        getDefaultStore().set(sessionTokenAtom, null);
      },
      onError: ({ message }) => onError(message),
    }),
  );

  if (!label) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Хэрэглэгчийн цэс"
          className="flex min-w-0 items-center gap-2 rounded-md px-1.5 py-1 outline-hidden transition-colors hover:bg-accent focus-visible:shadow-focus data-[state=open]:bg-accent"
        >
          <span
            className="flex size-9 flex-none items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary"
            aria-hidden
          >
            {initialsOf(label)}
          </span>
          <span className="hidden max-w-40 text-left leading-tight md:block">
            <span className="block truncate text-sm font-semibold">{label}</span>
            {config && (
              <span className="block truncate text-xs text-muted-foreground">
                {config.pos.name}
              </span>
            )}
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={6} className="w-56 p-1">
        <DropdownMenuLabel className="px-2 py-1.5">
          <span className="block truncate text-[13px] font-medium">{label}</span>
          {email && email !== label && (
            <span className="block truncate text-xs font-normal text-muted-foreground">
              {email}
            </span>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator className="-mx-1 my-1" />
        <DropdownMenuItem asChild className={itemClass}>
          <Link to="/settings">
            <SettingsIcon />
            Тохиргоо
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          className={itemClass}
          disabled={logout.isPending}
          onSelect={() => logout.mutate({})}
        >
          {logout.isPending ? <Loader2Icon className="animate-spin" /> : <LogOutIcon />}
          Гарах
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
