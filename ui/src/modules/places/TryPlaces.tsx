import { IconPlayerPlay, IconPlus, IconTrash } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import {
  amountStep,
  Button,
  fromAmountInput,
  Input,
  Label,
  toAmountInput,
  useItemKeys,
  useMoney,
} from 'erxes-ui';
import { useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ProductSelect } from '~/components/catalogPickers.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { usePlaceName } from '~/components/teamPickers.tsx';
import { useOrgCurrency } from '~/lib/people.ts';
import { refusalOf } from '~/lib/refusal.ts';
import type { PlacedLine } from '~/lib/types.ts';
import { client } from '~/orpc.ts';
import { type PlacesDraft, rulesInputOf } from './placesDraft.ts';

/** A product to try, how many, and at what unit price (its own when left blank). */
type Item = { productId: string | null; quantity: number; unitPrice: number | null };

const blankItem: Item = { productId: null, quantity: 1, unitPrice: null };

/** One product of the try: the product, how many and its unit price. */
const ItemRow = ({
  item,
  onChange,
  onRemove,
}: {
  item: Item;
  onChange: (item: Item) => void;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('sales');
  const currency = useOrgCurrency() ?? 'MNT';

  return (
    <div className="flex items-center gap-2">
      <ProductSelect
        label={t('product', 'Product')}
        empty={t('pick-product', 'Pick a product')}
        className="min-w-0 flex-1"
        value={item.productId}
        onChange={(productId) => onChange({ ...item, productId })}
      />
      <Input
        type="number"
        min={0}
        step="any"
        aria-label={t('quantity', 'Quantity')}
        className="w-24"
        value={item.quantity}
        onChange={(event) => onChange({ ...item, quantity: Number(event.target.value) })}
      />
      <Input
        type="number"
        min={0}
        step={amountStep(currency)}
        aria-label={t('unit-price', 'Unit price')}
        placeholder={t('own-price', 'Its price')}
        className="w-32"
        value={item.unitPrice === null ? '' : toAmountInput(item.unitPrice, currency)}
        onChange={(event) =>
          onChange({
            ...item,
            unitPrice:
              event.target.value === '' ? null : fromAmountInput(event.target.value, currency),
          })
        }
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t('remove', 'Remove')}
        onClick={onRemove}
      >
        <IconTrash />
      </Button>
    </div>
  );
};

/** Where each part of the products went, and by which rule. */
const Placed = ({ lines }: { lines: PlacedLine[] }) => {
  const { t } = useTranslation('sales');
  const money = useMoney();
  const placeName = usePlaceName();

  const parts = {
    whole: t('whole-packages', 'Whole packages'),
    loose: t('loose-units', 'Loose units'),
  };

  return (
    <ul aria-label={t('try-result', 'Where the lines go')} className="flex flex-col divide-y">
      {lines.map((line) => (
        <li
          key={`${String(line.line)}-${line.part ?? 'all'}`}
          className="grid grid-cols-1 gap-1 py-2 text-sm sm:grid-cols-3 sm:gap-3"
        >
          <span className="min-w-0">
            <span className="block truncate font-medium">{line.name}</span>
            <span className="text-xs text-muted-foreground">
              {line.quantity} × {money(line.unitPrice, line.currency)}
              {line.part && ` · ${parts[line.part]}`}
            </span>
          </span>
          <span>{placeName(line) || t('no-place', 'No branch or department')}</span>
          <span className="text-muted-foreground sm:text-right">
            {line.rule === null
              ? t('no-rule-matched', 'No rule: keeps its own')
              : t('place-rule-n', 'Rule {{n}}', { n: line.rule + 1 })}
          </span>
        </li>
      ))}
    </ul>
  );
};

/**
 * Tries the stage's rules as they are being edited on a few products: how their lines split and
 * where each part goes, before saving. Nothing is kept.
 */
export const TryPlaces = ({ form }: { form: UseFormReturn<PlacesDraft> }) => {
  const { t } = useTranslation('sales');
  const [items, setItems] = useState<Item[]>([blankItem]);
  const keys = useItemKeys(items.length);

  const tryIt = useMutation({
    mutationFn: () =>
      client.places.preview({
        ...rulesInputOf(form.getValues()),
        lines: items.flatMap(({ productId, quantity, unitPrice }) =>
          productId && quantity > 0
            ? [{ productId, quantity, ...(unitPrice !== null && { unitPrice }) }]
            : [],
        ),
      }),
  });

  const set = (index: number, item: Item) =>
    setItems(items.map((each, at) => (at === index ? item : each)));

  return (
    <SettingsSection
      title={t('try-it', 'Try it')}
      description={t(
        'try-places-hint',
        'See where lines of these products would go with the rules as they are here, before saving. Nothing is kept.',
      )}
    >
      <div className="flex flex-col gap-2">
        <Label>{t('products', 'Products')}</Label>
        {items.map((item, index) => (
          <ItemRow
            key={keys.keyAt(index)}
            item={item}
            onChange={(next) => set(index, next)}
            onRemove={() => {
              keys.removed(index);
              setItems(items.filter((_, at) => at !== index));
            }}
          />
        ))}
        <Button
          type="button"
          variant="secondary"
          className="self-start"
          onClick={() => {
            keys.added();
            setItems([...items, blankItem]);
          }}
        >
          <IconPlus />
          {t('add-product', 'Add product')}
        </Button>
      </div>
      <Button
        type="button"
        className="self-start"
        disabled={tryIt.isPending || !items.some((item) => item.productId)}
        onClick={() => tryIt.mutate()}
      >
        <IconPlayerPlay />
        {t('try', 'Try')}
      </Button>
      {tryIt.error && <p className="text-sm text-destructive-text">{refusalOf(tryIt.error)}</p>}
      {tryIt.data && <Placed lines={tryIt.data} />}
    </SettingsSection>
  );
};
