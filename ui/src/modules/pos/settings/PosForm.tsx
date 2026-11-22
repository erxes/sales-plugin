import { useMutation } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { SettingsForm } from '~/components/SettingsPage.tsx';
import { checkWith } from '~/lib/formCheck.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { PosDetail } from '~/lib/types.ts';
import { client, orpc } from '~/orpc.ts';
import { PaymentTypesEditor } from '~/components/PaymentTypesEditor.tsx';
import { PosLoyaltyFields } from './PosLoyaltyFields.tsx';
import { PosScreenFields } from './PosScreenFields.tsx';
import { GeneralFields, RuleFields, TillFields } from './PosFields.tsx';
import { PosTeamFields } from './PosTeamFields.tsx';
import { groupsOf, type PosValues, slotsOf, valuesOf } from './posDraft.ts';
import { ProductGroupsEditor } from './ProductGroupsEditor.tsx';
import { SlotsEditor } from './SlotsEditor.tsx';

const useSchema = () => {
  const { t } = useTranslation('sales');
  const needed = t('needed', 'Needed');
  const text = z.string().trim().min(1, needed);

  return z.object({
    name: z.string().trim().min(1, t('name-needed', 'A name is needed')),
    serviceChargePercent: z.number(t('percent-needed', 'A percent')).min(0).max(100),
    maxSkipNumber: z.int(t('whole-number', 'A whole number')).min(0).nullish(),
    paymentTypes: z.array(z.object({ type: text, title: text })),
    productGroups: z.array(z.object({ name: text })),
    slots: z.array(z.object({ code: text })).superRefine((slots, context) => {
      const seen = new Set<string>();

      for (const [index, slot] of slots.entries()) {
        const code = slot.code.trim();

        if (code && seen.has(code)) {
          context.addIssue({
            code: 'custom',
            path: [index, 'code'],
            message: t('slot-codes-repeat', 'Two tables have the same code.'),
          });
        }

        seen.add(code);
      }
    }),
  });
};

/** Whether a part of the form is as saved; both come from `valuesOf`, so keys keep their order. */
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The POS's settings, payments, menu and tables: one form, one Save. The
 * API keeps them apart, so Save sends only the parts that changed.
 */
export const PosForm = ({ pos }: { pos: PosDetail }) => {
  const { t } = useTranslation('sales');

  const form = useForm<PosValues>({
    defaultValues: valuesOf(pos),
    resolver: checkWith(useSchema()),
  });

  const handlers = useMutationHandlers([orpc.pos.key()]);

  const save = useMutation({
    onError: handlers.onError,
    mutationFn: async ({ productGroups, slots, ...settings }: PosValues) => {
      const { productGroups: savedGroups, slots: savedSlots, ...savedSettings } = valuesOf(pos);

      if (!same(settings, savedSettings)) await client.pos.update(settings);

      return {
        productGroups: same(productGroups, savedGroups)
          ? productGroups
          : groupsOf(await client.pos.setProductGroups({ posId: pos.id, groups: productGroups })),
        slots: same(slots, savedSlots)
          ? slots
          : slotsOf(await client.pos.setSlots({ posId: pos.id, slots })),
      };
    },
    onSuccess: async (saved, values) => {
      // New groups and tables come back with their ids, so the next Save keeps them.
      form.reset({ ...values, ...saved });
      toast({ title: t('pos-saved', 'POS saved') });
      await handlers.onSuccess();
    },
  });

  return (
    <SettingsForm
      form={form}
      canChange={useMe().can('pos.manage')}
      saving={save.isPending}
      onSave={(values) => save.mutate(values)}
    >
      <GeneralFields />
      <PosTeamFields />
      <TillFields />
      <PaymentTypesEditor
        walletOwners={['customer', 'company', 'user']}
        description={t(
          'pos-payments-hint',
          'Cash and the card terminal are always offered. Add other ways to pay, such as a bank app or a voucher.',
        )}
      />
      <PosLoyaltyFields />
      <RuleFields />
      <PosScreenFields />
      <ProductGroupsEditor />
      <SlotsEditor />
    </SettingsForm>
  );
};
