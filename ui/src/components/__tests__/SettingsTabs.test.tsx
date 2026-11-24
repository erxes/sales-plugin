import { IconBarcode, IconKey, IconLetterCase } from '@tabler/icons-react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { act } from 'react';
import { useForm } from 'react-hook-form';
import { describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { checkWith } from '~/lib/formCheck.ts';
import { click, render, tab, typeInto } from '~/test/render.ts';
import { TextSetting } from '~/components/SettingsFields.tsx';
import { SettingsTabs } from '~/components/SettingsTabs.tsx';

type Values = { name: string; code: string };

/** A shop's name on General, its code on Codes, and a token tab that acts at once. */
const ShopForm = ({ onSave, isNew }: { onSave: (values: Values) => void; isNew: boolean }) => {
  const form = useForm<Values>({
    defaultValues: { name: 'Shop', code: '' },
    resolver: checkWith(z.object({ name: z.string().trim().min(1, 'A name is needed') })),
  });

  return (
    <SettingsTabs
      label="Shop"
      form={form}
      saving={false}
      isNew={isNew}
      onSave={onSave}
      fieldTabs={{ name: 'general', code: 'codes' }}
      tabs={[
        {
          value: 'general',
          label: 'General',
          icon: IconLetterCase,
          content: <TextSetting control={form.control} name="name" label="Name" />,
        },
        {
          value: 'codes',
          label: 'Codes',
          icon: IconBarcode,
          content: <TextSetting control={form.control} name="code" label="Code" />,
        },
      ]}
      actions={[{ value: 'token', label: 'Token', icon: IconKey, content: <p>Issue a token</p> }]}
    />
  );
};

const page = async ({ search = '', isNew = false } = {}) => {
  const onSave = vi.fn<(values: Values) => void>();

  await render(
    <NuqsTestingAdapter searchParams={search}>
      <ShopForm onSave={onSave} isNew={isNew} />
    </NuqsTestingAdapter>,
  );

  return onSave;
};

const button = (name: string) =>
  [...document.querySelectorAll('button')].find((each) => each.textContent === name);

const inputLabelled = (text: string) => {
  const label = [...document.querySelectorAll('label')].find((each) => each.textContent === text);

  return document.querySelector<HTMLInputElement>(`#${CSS.escape(label?.htmlFor ?? '')}`);
};

/** Whether the element is on the page and not in a hidden tab. */
const shown = (element: Element | null | undefined) =>
  Boolean(element) && !element?.closest('[hidden]');

/** Lets react-hook-form's async check, and the tab it opens, finish. */
const settle = async () => act(async () => new Promise((done) => setTimeout(done, 60)));

describe('SettingsTabs', () => {
  it('shows one tab at a time, starting on the one the address names', async () => {
    await page({ search: '?section=codes' });

    expect(shown(inputLabelled('Code'))).toBe(true);
    expect(shown(inputLabelled('Name'))).toBe(false);

    await click(tab('General'));

    expect(shown(inputLabelled('Name'))).toBe(true);
    expect(shown(inputLabelled('Code'))).toBe(false);
  });

  it('marks the tab with an unsaved change until Discard', async () => {
    await page();
    await click(tab('Codes'));
    await typeInto(inputLabelled('Code'), 'S1');

    expect(tab('Codes')?.textContent).toContain('Not saved');
    expect(tab('General')?.textContent).not.toContain('Not saved');

    await click(button('Discard'));

    expect(tab('Codes')?.textContent).not.toContain('Not saved');
  });

  it('opens the tab with a broken rule when Save finds one, and saves nothing', async () => {
    const onSave = await page();

    await typeInto(inputLabelled('Name'), '');
    await click(tab('Codes'));
    await click(button('Save'));
    await settle();

    expect(shown(inputLabelled('Name'))).toBe(true);
    expect(tab('General')?.textContent).toContain('Needs a fix');
    expect(document.body.textContent).toContain('A name is needed');
    expect(onSave).not.toHaveBeenCalled();
  });

  it('steps a new record through its tabs, and keeps the bar off a tab that acts at once', async () => {
    await page({ isNew: true });
    await click(button('Next: Codes'));

    expect(shown(inputLabelled('Code'))).toBe(true);
    expect(button('Next: Token')).toBeUndefined();
    expect(shown(button('Save'))).toBe(true);

    await click(tab('Token'));

    expect(shown(document.querySelector('p'))).toBe(true);
    expect(shown(button('Save'))).toBe(false);
  });
});
