import { useAtom } from 'jotai';
import { MonitorIcon, PrinterIcon } from 'lucide-react';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { MODE_LABELS, MODES, type Mode } from '@/lib/constants';
import { modeAtom, printOnlyNewItemsAtom, scrollWidthAtom } from '@/store/ui.store';
import { SettingsRow, SettingsSection } from './components/SettingsSection';

const MAX_SCROLL_WIDTH = 48;

const isMode = (value: string): value is Mode => MODES.some((mode) => mode === value);

const ChooseTheme = () => {
  const [mode, setMode] = useAtom(modeAtom);

  return (
    <SettingsRow
      title="Загвар"
      description="Кассын дэлгэцийн төрөл"
      htmlFor="posTheme"
      control={
        <Select value={mode} onValueChange={(value) => isMode(value) && setMode(value)}>
          <SelectTrigger id="posTheme" className="h-8 w-40 text-[13px] font-medium">
            <SelectValue placeholder="Сонгох" />
          </SelectTrigger>
          <SelectContent>
            {MODES.map((one) => (
              <SelectItem key={one} value={one}>
                {MODE_LABELS[one]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      }
    />
  );
};

const ScrollerWidth = () => {
  const [width, setWidth] = useAtom(scrollWidthAtom);

  return (
    <SettingsRow
      title="Гүйлгэх зурвасын өргөн"
      description={`Жагсаалтын scroll-ийн өргөн, px (дээд тал нь ${MAX_SCROLL_WIDTH})`}
      htmlFor="scrollWidth"
      control={
        <Input
          id="scrollWidth"
          type="number"
          min={0}
          max={MAX_SCROLL_WIDTH}
          className="h-8 w-20 text-right text-[13px] tabular-nums"
          value={width}
          onChange={(event) =>
            setWidth(Math.min(MAX_SCROLL_WIDTH, Math.max(0, Number(event.target.value) || 0)))
          }
        />
      }
    />
  );
};

/** How the till looks on this device. */
export const AppearanceSettings = () => (
  <SettingsSection
    title="Дэлгэц"
    description="Кассын загвар, жагсаалтын харагдац"
    Icon={MonitorIcon}
  >
    <ChooseTheme />
    <ScrollerWidth />
  </SettingsSection>
);

/** The kitchen tickets this device prints, when the POS prints them without a kitchen screen. */
export const PrintingSettings = () => {
  const [onlyNew, setOnlyNew] = useAtom(printOnlyNewItemsAtom);

  return (
    <SettingsSection title="Хэвлэлт" description="Бэлтгэлийн хуудас хэвлэх" Icon={PrinterIcon}>
      <SettingsRow
        title="Зөвхөн шинэ барааг хэвлэх"
        description="Бэлтгэлийн хуудсанд өмнө хэвлээгүй барааг л хэвлэнэ"
        htmlFor="printOnlyNew"
        control={<Switch id="printOnlyNew" checked={onlyNew} onCheckedChange={setOnlyNew} />}
      />
    </SettingsSection>
  );
};
