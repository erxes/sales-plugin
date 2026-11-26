import { useSetAtom } from 'jotai';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from '@/components/ui/use-toast';
import { posIdAtom } from '@/store/session.store';
import { TokenForm } from './configsFetch';

/**
 * Sets the hub up for one more POS, by the token erxes showed for it in the POS's Sign-in
 * settings. The login screen's picker then offers every POS the hub has, the new one picked.
 */
export const AddPos = () => {
  const [open, setOpen] = useState(false);
  const setPosId = useSetAtom(posIdAtom);

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="text-muted-foreground"
        onClick={() => setOpen(true)}
      >
        POS нэмэх
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>POS нэмэх</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            erxes-ийн POS тохиргооны «Нэвтрэлт» хэсэгт гаргасан token-ыг оруулна уу.
          </p>
          <TokenForm
            submit="Нэмэх"
            onAdded={(pos) => {
              setPosId(pos.id);
              setOpen(false);
              toast({ variant: 'success', description: `${pos.name} нэмэгдлээ` });
            }}
          />
        </DialogContent>
      </Dialog>
    </>
  );
};
