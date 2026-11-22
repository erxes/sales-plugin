import { IconPlayerPlay, IconPlus, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Input, Label, Select, useItemKeys } from 'erxes-ui';
import { useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { ProductSelect } from '~/components/catalogPickers.tsx';
import { Picker } from '~/components/Picker.tsx';
import { CompanyPicker, CustomerPicker } from '~/components/pickers.tsx';
import { FieldGrid, PlainField } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { useMe } from '~/lib/me.ts';
import { client, orpc } from '~/orpc.ts';
import { type PlanDraft, planInputOf } from './draft.ts';
import { TryResult } from './TryResult.tsx';

type Item = { productId: string | null; quantity: number };

/** A refused input: what the API said of each field. */
const Refusal = z.object({
  data: z.object({ issues: z.array(z.object({ message: z.string() })).min(1) }),
});

/** Each problem the API named in the plan as typed, or its message. */
const refusalOf = (error: Error) =>
  Refusal.safeParse(error)
    .data?.data.issues.map((issue) => issue.message)
    .join(' · ') ?? error.message;

type BuyerKind = 'none' | 'customer' | 'company';

/** The plan's first products, so a try starts with something it prices. */
const startItems = (draft: PlanDraft): Item[] =>
  [...new Set([...draft.productIds, ...draft.bundles.flat()])]
    .slice(0, 3)
    .map((productId) => ({ productId, quantity: 1 }));

/** Where the sale is: anywhere, at one of the POS, or as a deal of a pipeline. */
const usePlaces = () => {
  const { t } = useTranslation('sales');
  const seesPos = useMe().sees('pos.view');
  const boards = useQuery(orpc.boards.list.queryOptions({ input: {} }));
  const tills = useQuery({ ...orpc.pos.list.queryOptions({ input: {} }), enabled: seesPos });

  return [
    ...(tills.data ?? []).map((pos) => ({
      value: `pos:${pos.id}`,
      label: t('at-pos', 'At {{name}}', { name: pos.name }),
    })),
    ...(boards.data ?? []).flatMap((board) =>
      board.pipelines.map((pipeline) => ({
        value: `deal:${pipeline.id}`,
        label: t('deal-in', 'A deal in {{name}}', { name: `${board.name} › ${pipeline.name}` }),
      })),
    ),
  ];
};

const whereOf = (place: string | null) => {
  const [kind, id = ''] = place?.split(':') ?? [];

  if (kind === 'pos') return { kind: 'pos' as const, posId: id };

  if (kind === 'deal') return { kind: 'deal' as const, pipelineId: id };

  return { kind: 'anywhere' as const };
};

/** The products of the sale, each with how many, added and taken off here. */
const Items = ({ items, onChange }: { items: Item[]; onChange: (items: Item[]) => void }) => {
  const { t } = useTranslation('sales');
  const keys = useItemKeys(items.length);

  const set = (index: number, item: Item) =>
    onChange(items.map((each, at) => (at === index ? item : each)));

  return (
    <div className="flex flex-col gap-2">
      <Label>{t('products', 'Products')}</Label>
      {items.map((item, index) => (
        <div key={keys.keyAt(index)} className="flex items-center gap-2">
          <ProductSelect
            label={t('product', 'Product')}
            empty={t('pick-product', 'Pick a product')}
            className="min-w-0 flex-1"
            value={item.productId}
            onChange={(productId) => set(index, { ...item, productId })}
          />
          <Input
            type="number"
            min={0}
            step="any"
            aria-label={t('quantity', 'Quantity')}
            className="w-24"
            value={item.quantity}
            onChange={(event) => set(index, { ...item, quantity: Number(event.target.value) })}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t('remove', 'Remove')}
            onClick={() => {
              keys.removed(index);
              onChange(items.filter((_, at) => at !== index));
            }}
          >
            <IconTrash />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="secondary"
        className="self-start"
        onClick={() => {
          keys.added();
          onChange([...items, { productId: null, quantity: 1 }]);
        }}
      >
        <IconPlus />
        {t('add-product', 'Add product')}
      </Button>
    </div>
  );
};

/** The buyer of the sale: nobody, a customer or a company. */
const Buyer = ({
  kind,
  id,
  onChange,
}: {
  kind: BuyerKind;
  id: string | null;
  onChange: (kind: BuyerKind, id: string | null) => void;
}) => {
  const { t } = useTranslation('sales');

  const kinds = {
    none: t('nobody', 'Nobody'),
    customer: t('customer', 'Customer'),
    company: t('company', 'Company'),
  };

  return (
    <PlainField label={t('buyer', 'Buyer')}>
      <div className="flex gap-2">
        <Select
          value={kind}
          onValueChange={(next) =>
            onChange(next === 'customer' || next === 'company' ? next : 'none', null)
          }
        >
          <Select.Trigger className="h-8 w-32" aria-label={t('buyer', 'Buyer')}>
            <Select.Value />
          </Select.Trigger>
          <Select.Content>
            {(['none', 'customer', 'company'] as const).map((each) => (
              <Select.Item key={each} value={each}>
                {kinds[each]}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>
        {kind === 'customer' && (
          <CustomerPicker
            variant="outline"
            className="min-w-0 flex-1"
            value={id}
            onChange={(next) => onChange(kind, next)}
          />
        )}
        {kind === 'company' && (
          <CompanyPicker
            variant="outline"
            className="min-w-0 flex-1"
            value={id}
            onChange={(next) => onChange(kind, next)}
          />
        )}
      </div>
    </PlainField>
  );
};

/**
 * Tries a sale with the plan as it is being edited: where, for whom, when and what, priced as
 * if the plan were saved and active, beside every other plan. Nothing is saved.
 */
export const TryCard = ({
  form,
  planId,
  posId,
}: {
  form: UseFormReturn<PlanDraft>;
  planId?: string | undefined;
  /** The POS the sale starts at. */
  posId?: string | null | undefined;
}) => {
  const { t } = useTranslation('sales');
  const places = usePlaces();
  const [place, setPlace] = useState(posId ? `pos:${posId}` : null);

  const [buyer, setBuyer] = useState<{ kind: BuyerKind; id: string | null }>({
    kind: 'none',
    id: null,
  });

  const [at, setAt] = useState('');
  const [items, setItems] = useState(() => startItems(form.getValues()));

  const tryIt = useMutation({
    mutationFn: () =>
      client.pricing.preview({
        ...(planId && { planId }),
        // A plan being set up may have no name yet; trying it needs none.
        plan: planInputOf({
          ...form.getValues(),
          name: form.getValues().name.trim() || t('new-plan', 'New plan'),
        }),
        where: whereOf(place),
        ...(buyer.kind !== 'none' && buyer.id && { customer: { type: buyer.kind, id: buyer.id } }),
        ...(at && { at }),
        items: items.flatMap((item) =>
          item.productId && item.quantity > 0
            ? [{ productId: item.productId, quantity: item.quantity }]
            : [],
        ),
      }),
  });

  return (
    <SettingsSection
      title={t('try-it', 'Try it')}
      description={t(
        'try-it-hint',
        'Price a sale with the plan as it is here, before saving. Nothing is kept.',
      )}
    >
      <FieldGrid>
        <PlainField label={t('where', 'Where')}>
          <Picker
            variant="outline"
            label={t('where', 'Where')}
            none={t('anywhere', 'Anywhere')}
            options={places}
            value={place}
            onChange={setPlace}
          />
        </PlainField>
        <PlainField label={t('checkout-at', 'Checkout at')}>
          <Input
            type="datetime-local"
            aria-label={t('checkout-at', 'Checkout at')}
            value={at}
            onChange={(event) => setAt(event.target.value)}
          />
        </PlainField>
      </FieldGrid>
      <Buyer kind={buyer.kind} id={buyer.id} onChange={(kind, id) => setBuyer({ kind, id })} />
      <Items items={items} onChange={setItems} />
      <Button
        type="button"
        className="self-start"
        disabled={tryIt.isPending}
        onClick={() => tryIt.mutate()}
      >
        <IconPlayerPlay />
        {t('try', 'Try')}
      </Button>
      {tryIt.error && <p className="text-sm text-destructive-text">{refusalOf(tryIt.error)}</p>}
      {tryIt.data && <TryResult result={tryIt.data} />}
    </SettingsSection>
  );
};
