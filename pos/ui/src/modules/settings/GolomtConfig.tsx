import { useAtom } from 'jotai';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/use-toast';
import { useConfig } from '@/hooks/useConfig';
import { golomtIdAtom, golomtPortNoAtom } from '@/store/ui.store';

/**
 * This device's Golomt terminal, which a cash-up asks to settle: its id, and its port when it
 * isn't the usual one. Shown at a POS that takes Golomt's cards.
 */
export const GolomtConfig = () => {
  const { config } = useConfig();
  const [savedId, saveId] = useAtom(golomtIdAtom);
  const [savedPort, savePort] = useAtom(golomtPortNoAtom);
  const [terminalId, setTerminalId] = useState(savedId);
  const [portNo, setPortNo] = useState(savedPort);

  if (!config.pos.paymentTypes.some((one) => one.type === 'golomtCard')) return null;

  return (
    <form
      className="w-full pb-5"
      onSubmit={(event) => {
        event.preventDefault();
        saveId(terminalId.trim());
        savePort(portNo.trim());
        toast({ description: 'Амжилттай' });
      }}
    >
      <Label htmlFor="golomtId">Golomt Terminal ID</Label>
      <div className="flex items-center space-x-2 pt-1">
        <Input
          id="golomtId"
          placeholder="Терминалийн ID-г оруулана уу"
          required
          value={terminalId}
          onChange={(event) => setTerminalId(event.target.value)}
        />
        <Input
          aria-label="Golomt terminal port"
          placeholder="Терминалийн dev-PORT-г оруулана уу"
          value={portNo}
          onChange={(event) => setPortNo(event.target.value)}
        />
        <Button className="font-semibold">Хадгалах</Button>
      </div>
    </form>
  );
};
