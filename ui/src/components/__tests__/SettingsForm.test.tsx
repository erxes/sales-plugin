import { act } from 'react';
import { useForm } from 'react-hook-form';
import { describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { checkWith } from '~/lib/formCheck.ts';
import { click, render, typeInto } from '~/test/render.ts';
import { TextSetting } from '~/components/SettingsFields.tsx';
import { SettingsForm } from '~/components/SettingsPage.tsx';

type Values = { name: string; code: string };

const NameForm = ({ onSave }: { onSave: (values: Values) => void }) => {
  const form = useForm<Values>({
    defaultValues: { name: 'Shop', code: '' },
    resolver: checkWith(z.object({ name: z.string().trim().min(1, 'A name is needed') })),
  });

  return (
    <SettingsForm form={form} saving={false} onSave={onSave}>
      <TextSetting control={form.control} name="name" label="Name" />
      <TextSetting control={form.control} name="code" label="Code" />
    </SettingsForm>
  );
};

const button = (name: string) =>
  [...document.querySelectorAll('button')].find((each) => each.textContent === name);

const inputLabelled = (text: string) => {
  const label = [...document.querySelectorAll('label')].find((each) => each.textContent === text);

  return document.querySelector<HTMLInputElement>(`#${CSS.escape(label?.htmlFor ?? '')}`);
};

/** Lets react-hook-form's async check and the re-render it causes finish. */
const settle = async () => act(async () => new Promise((done) => setTimeout(done, 0)));

describe('SettingsForm', () => {
  it('keeps Discard and Save off until something changes, and Discard puts it back', async () => {
    await render(<NameForm onSave={vi.fn<(values: Values) => void>()} />);

    expect(button('Discard')?.disabled).toBe(true);
    expect(button('Save')?.disabled).toBe(true);

    await typeInto(inputLabelled('Code'), 'S1');
    expect(button('Discard')?.disabled).toBe(false);
    expect(button('Save')?.disabled).toBe(false);

    await click(button('Discard'));
    expect(inputLabelled('Code')?.value).toBe('');
    expect(button('Save')?.disabled).toBe(true);
  });

  it('shows a broken rule under its field and saves only once it holds', async () => {
    const onSave = vi.fn<(values: Values) => void>();

    await render(<NameForm onSave={onSave} />);
    await typeInto(inputLabelled('Name'), '');
    await click(button('Save'));
    await settle();

    expect(document.body.textContent).toContain('A name is needed');
    expect(inputLabelled('Name')?.getAttribute('aria-invalid')).toBe('true');
    expect(onSave).not.toHaveBeenCalled();

    await typeInto(inputLabelled('Name'), 'Market');
    await click(button('Save'));
    await settle();

    expect(onSave).toHaveBeenCalledWith({ name: 'Market', code: '' }, expect.anything());
  });
});
