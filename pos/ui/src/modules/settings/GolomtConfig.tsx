import { useAtom } from 'jotai';
import { CreditCardIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/use-toast';
import { golomtIdAtom, golomtPortNoAtom } from '@/store/ui.store';
import { SettingsSection } from './components/SettingsSection';

const labelClass = 'text-[11px] font-medium text-muted-foreground';
const inputClass = 'h-8 text-[13px]';

/**
 * This device's Golomt terminal, which a cash-up asks to settle: its id, and its port when it
 * isn't the usual one. The section shows only at a POS that takes Golomt's cards.
 */
export const GolomtConfig = () => {
  const [savedId, saveId] = useAtom(golomtIdAtom);
  const [savedPort, savePort] = useAtom(golomtPortNoAtom);
  const [terminalId, setTerminalId] = useState(savedId);
  const [portNo, setPortNo] = useState(savedPort);

  return (
    <SettingsSection
      title="Голомт банк"
      description="Картын терминалын ID болон холболтын порт"
      Icon={CreditCardIcon}
    >
      <form
        className="space-y-3 p-2"
        onSubmit={(event) => {
          event.preventDefault();
          saveId(terminalId.trim());
          savePort(portNo.trim());
          toast({ variant: 'success', description: 'Амжилттай хадгаллаа' });
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="golomtId" className={labelClass}>
              Терминалын ID
            </Label>
            <Input
              id="golomtId"
              placeholder="Терминалын ID"
              className={inputClass}
              required
              value={terminalId}
              onChange={(event) => setTerminalId(event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="golomtPortNo" className={labelClass}>
              Порт
            </Label>
            <Input
              id="golomtPortNo"
              placeholder="Терминалын dev-PORT"
              className={inputClass}
              value={portNo}
              onChange={(event) => setPortNo(event.target.value)}
            />
          </div>
        </div>
        <div className="flex justify-end">
          <Button type="submit" className="h-8 rounded px-3 text-[13px] font-medium">
            Хадгалах
          </Button>
        </div>
      </form>
    </SettingsSection>
  );
};
