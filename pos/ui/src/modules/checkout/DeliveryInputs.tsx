import { IconAlarm, IconAlignLeft, IconCircleX } from '@tabler/icons-react';
import { Button, Collapsible, PanelFormRow, PanelSection, Switch, Textarea } from 'erxes-ui';
import { useAtom, useSetAtom } from 'jotai';
import { useState } from 'react';
import { useActiveOrder } from '@/hooks/useActiveOrder';
import { OrderCancel } from '@/modules/history/OrderCancel';
import { cartChangedAtom } from '@/store/cart.store';
import { descriptionAtom, isPreAtom } from '@/store/order.store';
import { Delivery } from './Delivery';
import { DirectDiscount } from './DirectDiscount';

const PreOrder = () => {
  const [isPre, setIsPre] = useAtom(isPreAtom);
  const setChanged = useSetAtom(cartChangedAtom);
  const { paid } = useActiveOrder();

  return (
    <PanelFormRow label="Урьдчилсан" icon={IconAlarm} htmlFor="isPre">
      <div className="flex h-7 items-center px-2">
        <Switch
          id="isPre"
          size="sm"
          aria-label="Урьдчилсан захиалга эсэх"
          checked={isPre}
          onCheckedChange={(checked) => {
            setIsPre(checked);
            setChanged(true);
          }}
          disabled={paid > 0}
        />
      </div>
    </PanelFormRow>
  );
};

const Description = () => {
  const [description, setDescription] = useAtom(descriptionAtom);
  const setChanged = useSetAtom(cartChangedAtom);

  return (
    <PanelFormRow label="Тайлбар" icon={IconAlignLeft} htmlFor="orderDescription">
      <Textarea
        id="orderDescription"
        text="sm"
        placeholder="Тайлбар бичих"
        className="min-h-7 max-h-20 resize-none"
        rows={1}
        value={description}
        onChange={(event) => {
          setDescription(event.target.value);
          setChanged(true);
        }}
      />
    </PanelFormRow>
  );
};

const CancelOrder = () => {
  const { order } = useActiveOrder();
  const [open, setOpen] = useState(false);

  if (!order) return null;

  return (
    <div className="mt-1 border-t pt-2">
      <Button variant="ghost" tone="destructive" size="sm" onClick={() => setOpen(true)}>
        <IconCircleX />
        Захиалга цуцлах
      </Button>
      <OrderCancel order={order} open={open} onOpenChange={setOpen} />
    </div>
  );
};

export const DeliveryInputs = () => (
  <Collapsible.Panel className="max-h-80 overflow-y-auto border-t bg-background">
    <PanelSection title="Нэмэлт мэдээлэл">
      <Delivery />
      <PreOrder />
      <Description />
      <DirectDiscount />
      <CancelOrder />
    </PanelSection>
  </Collapsible.Panel>
);
