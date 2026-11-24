import { useAtom } from 'jotai';
import { XCircleIcon } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Image } from '@/components/ui/image';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useConfig } from '@/hooks/useConfig';
import { MODE_LABELS, MODES, type Mode } from '@/lib/constants';
import { formatDate } from '@/lib/dates';
import { modeAtom, printOnlyNewItemsAtom, scrollWidthAtom } from '@/store/ui.store';
import { SettingsButton } from './components/Button';
import { FetchRemainders } from './FetchRemainders';
import { GolomtConfig } from './GolomtConfig';
import { DeleteOrders, SyncOrders, SyncState } from './SyncOrders';
import { SyncConfig } from './SyncConfig';

const isMode = (value: string): value is Mode => MODES.some((mode) => mode === value);

/** Who is signed in, and the POS this hub runs. */
const Profile = () => {
  const { config, user } = useConfig();

  return (
    <>
      <Image alt="" src="/user.png" height={80} width={80} className="rounded-full" />
      <div className="mb-1 mt-3 font-bold">{user.fullName}</div>
      <div className="mb-5">{user.email}</div>
      <div className="mb-4 w-full rounded-lg bg-neutral-100 py-2 text-center">
        <p>{config.pos.name}</p>
        <div className="font-bold">{formatDate(config.pos.lastSyncedAt)}</div>
      </div>
    </>
  );
};

/** The till's layout on this device. */
const ChooseTheme = () => {
  const [mode, setMode] = useAtom(modeAtom);

  return (
    <div className="relative w-full rounded-lg bg-black text-sm">
      <Select value={mode} onValueChange={(value) => isMode(value) && setMode(value)}>
        <SelectTrigger className="h-auto border-none p-3 pt-7 text-sm font-extrabold text-white">
          <SelectValue placeholder="сонгох" />
        </SelectTrigger>
        <SelectContent>
          {MODES.map((one) => (
            <SelectItem key={one} value={one}>
              {MODE_LABELS[one]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <small className="absolute left-3 top-2 font-bold leading-4 text-white/80">
        Theme сонгох
      </small>
    </div>
  );
};

const ScrollerWidth = () => {
  const [width, setWidth] = useAtom(scrollWidthAtom);

  return (
    <div className="w-full pb-5">
      <Label className="block pb-1" htmlFor="scroll-width">
        Scroll-ийн өргөн
      </Label>
      <Input
        id="scroll-width"
        value={width}
        onChange={(event) => setWidth(Number(event.target.value))}
        type="number"
        max={48}
      />
    </div>
  );
};

/** Shown when the POS prints kitchen tickets without a kitchen screen. */
const PrintItemStatus = () => {
  const { config } = useConfig();
  const [onlyNew, setOnlyNew] = useAtom(printOnlyNewItemsAtom);
  const { isActive, isPrint } = config.pos.kitchenScreen;

  if (isActive || !isPrint) return null;

  return (
    <Label className="flex w-full items-center gap-2 pb-5" htmlFor="printOnlyNew">
      <Checkbox
        id="printOnlyNew"
        checked={onlyNew}
        onCheckedChange={(checked) => setOnlyNew(checked === true)}
      />
      Зөвхөн шинэ бүтээгдэхүүнийг хэвлэх
    </Label>
  );
};

/** The device's settings, as the old client showed them over the till. */
export const SettingsPage = () => {
  const { config, isAdmin } = useConfig();

  return (
    <div className="flex h-screen w-screen justify-center bg-black md:items-center">
      <ScrollArea className="h-screen overflow-hidden bg-white md:h-176 md:max-h-[95vh] md:rounded-lg">
        <div className="mx-auto flex w-screen max-w-lg flex-col items-center justify-center px-4 py-5 md:px-8">
          <Profile />
          <ChooseTheme />
          <div className="my-5 grid w-full grid-cols-3 gap-x-2 gap-y-3">
            <SyncConfig>Resync Config</SyncConfig>
            <SyncOrders />
            {config.pos.showRemainder && <FetchRemainders />}
            <SettingsButton Component="a" href={config.settingsUrl} target="_blank">
              erxes
            </SettingsButton>
          </div>
          <SyncState />
          {isAdmin && <DeleteOrders />}
          <GolomtConfig />
          <ScrollerWidth />
          <PrintItemStatus />
        </div>
      </ScrollArea>
      <Button
        Component={Link}
        to="/"
        aria-label="Хаах"
        className="absolute right-5 top-5 h-auto rounded-lg bg-neutral-300 p-1 hover:bg-white/20 hover:text-white md:rounded-full md:bg-transparent"
        variant="ghost"
      >
        <XCircleIcon className="h-6 w-6 text-white" />
      </Button>
    </div>
  );
};
