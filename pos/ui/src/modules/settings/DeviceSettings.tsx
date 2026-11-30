import { Form, Input, Select, Switch } from 'erxes-ui';
import { useAtom } from 'jotai';
import { MODE_LABELS, MODES, type Mode } from '@/lib/constants';
import { modeAtom, printOnlyNewItemsAtom, scrollWidthAtom } from '@/store/ui.store';
import { SettingsRow, SettingsRows } from './SettingsRow';

const MAX_SCROLL_WIDTH = 48;

const ChooseTheme = () => {
  const [mode, setMode] = useAtom(modeAtom);

  return (
    <SettingsRow
      title="Загвар"
      description="Кассын дэлгэцийн төрөл"
      htmlFor="posTheme"
      control={
        <Select<Mode> value={mode} onValueChange={setMode}>
          <Select.Trigger id="posTheme" variant="bordered" className="w-44">
            <Select.Value placeholder="Сонгох" />
          </Select.Trigger>
          <Select.Content>
            {MODES.map((one) => (
              <Select.Item key={one} value={one}>
                {MODE_LABELS[one]}
              </Select.Item>
            ))}
          </Select.Content>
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
          className="w-24"
          value={width}
          onChange={(event) =>
            setWidth(Math.min(MAX_SCROLL_WIDTH, Math.max(0, Number(event.target.value) || 0)))
          }
        />
      }
    />
  );
};

export const AppearanceSettings = () => (
  <Form.Section title="Дэлгэц" description="Кассын загвар, жагсаалтын харагдац">
    <SettingsRows>
      <ChooseTheme />
      <ScrollerWidth />
    </SettingsRows>
  </Form.Section>
);

export const PrintingSettings = () => {
  const [onlyNew, setOnlyNew] = useAtom(printOnlyNewItemsAtom);

  return (
    <Form.Section title="Хэвлэлт" description="Бэлтгэлийн хуудас хэвлэх">
      <SettingsRows>
        <SettingsRow
          title="Зөвхөн шинэ барааг хэвлэх"
          description="Бэлтгэлийн хуудсанд өмнө хэвлээгүй барааг л хэвлэнэ"
          htmlFor="printOnlyNew"
          control={<Switch id="printOnlyNew" checked={onlyNew} onCheckedChange={setOnlyNew} />}
        />
      </SettingsRows>
    </Form.Section>
  );
};
