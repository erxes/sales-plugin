import { useMutation } from '@tanstack/react-query';
import { getDefaultStore, useAtomValue } from 'jotai';
import {
  FileBarChart2Icon,
  HistoryIcon,
  HourglassIcon,
  LogOutIcon,
  type LucideIcon,
  MenuIcon,
  PackagePlus,
  SettingsIcon,
  TimerResetIcon,
} from 'lucide-react';
import { Link } from 'react-router';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { onError } from '@/components/ui/use-toast';
import { useConfig } from '@/hooks/useConfig';
import { orpc } from '@/lib/orpc';
import { cn } from '@/lib/utils';
import { sessionTokenAtom } from '@/store/session.store';
import { modeAtom } from '@/store/ui.store';

const Screen = z.object({ isActive: z.boolean().optional() });

const Permissions = z.object({
  cashiers: z.object({ seeReport: z.boolean().optional() }).optional(),
});

interface Item {
  href: string;
  Icon: LucideIcon;
  text: string;
}

const MenuItem = ({ href, Icon, text }: Item) => (
  <DropdownMenuItem asChild>
    <Button
      className="w-full justify-start mb-1"
      variant="ghost"
      size="sm"
      Component={Link}
      to={`/${href}`}
    >
      <Icon className="mr-2 h-5 w-5" />
      {text}
    </Button>
  </DropdownMenuItem>
);

const Logout = () => {
  const logout = useMutation(
    orpc.auth.logout.mutationOptions({
      onSuccess: () => {
        getDefaultStore().set(sessionTokenAtom, null);
      },
      onError: ({ message }) => onError(message),
    }),
  );

  return (
    <DropdownMenuItem asChild>
      <Button
        className="w-full justify-start"
        variant="ghost"
        size="sm"
        loading={logout.isPending}
        onClick={() => logout.mutate({})}
      >
        <LogOutIcon className="mr-2 h-5 w-5" />
        Гарах
      </Button>
    </DropdownMenuItem>
  );
};

/** The till's menu: history, cash-up, settings, and the kitchen, waiting and report pages it has. */
export const HeaderMenu = () => {
  const mode = useAtomValue(modeAtom);
  const { config, isAdmin } = useConfig();
  const kitchen = Screen.safeParse(config.pos.kitchenScreen).data?.isActive;
  const waiting = Screen.safeParse(config.pos.waitingScreen).data?.isActive;
  const seeReport = Permissions.safeParse(config.pos.permissionConfig).data?.cashiers?.seeReport;

  const menu: Item[] = [
    { href: 'history', Icon: HistoryIcon, text: 'Захиалгын түүх' },
    { href: 'cover', Icon: TimerResetIcon, text: 'Хаалт' },
    { href: 'settings', Icon: SettingsIcon, text: 'Тохиргоо' },
    ...(kitchen ? [{ href: 'progress', Icon: PackagePlus, text: 'Бэлтгэл' }] : []),
    ...(waiting ? [{ href: 'waiting', Icon: HourglassIcon, text: 'Хүлээлгэ' }] : []),
    ...(isAdmin || seeReport ? [{ href: 'report', Icon: FileBarChart2Icon, text: 'Тайлан' }] : []),
  ];

  return (
    <div
      className={cn(
        'p-1 rounded-md bg-neutral-100 flex items-center justify-center',
        ['main', 'coffee-shop'].includes(mode) && 'sm:mr-2',
      )}
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="h-auto rounded-xs bg-white p-1" aria-label="Цэс">
            <MenuIcon className="h-6 w-6" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="p-3 min-w-[200px]">
          {menu.map((item) => (
            <MenuItem {...item} key={item.href} />
          ))}
          <DropdownMenuSeparator />
          <Logout />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
};
