import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAtomValue, useSetAtom } from 'jotai';
import { Eye, EyeOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { onError } from '@/components/ui/use-toast';
import { orpc } from '@/lib/orpc';
import { SyncConfig } from '@/modules/settings/SyncConfig';
import { configAtom, currentPosIdAtom } from '@/store/config.store';
import { sessionTokenAtom } from '@/store/session.store';
import { AddPos } from '../addPos';
import { ChooseConfig } from '../chooseConfig';

const PASSWORD_REVEAL_TIMEOUT = 10_000;

const FormSchema = z.object({
  email: z.email({ error: 'Нэвтрэхийн тулд имэйл оруулна уу.' }),
  password: z
    .string({ error: 'Нэвтрэхийн тулд нууц үг оруулна уу' })
    .min(8, { message: 'Нууц үг хамгийн багадаа 8 тэмдэгт байх ёстой' }),
});

type Credentials = z.infer<typeof FormSchema>;

const PasswordInput = ({
  field,
}: {
  field: { value?: string; onChange: (value: string) => void };
}) => {
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    if (!showPassword) return;

    const timer = setTimeout(() => setShowPassword(false), PASSWORD_REVEAL_TIMEOUT);

    return () => clearTimeout(timer);
  }, [showPassword]);

  return (
    <div className="relative">
      <Input
        type={showPassword ? 'text' : 'password'}
        className="pr-10"
        value={field.value ?? ''}
        onChange={(event) => field.onChange(event.target.value)}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => setShowPassword((prev) => !prev)}
        aria-label={showPassword ? 'Нууц үг нуух' : 'Нууц үг харах'}
        className="absolute inset-y-0 right-1 my-auto h-8 w-8 text-muted-foreground hover:text-foreground"
      >
        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </Button>
    </div>
  );
};

/** Under the form: pull the POS's settings again, add another POS, or open them in erxes. */
const LoginLinks = ({ settingsUrl }: { settingsUrl: string }) => (
  <div className="flex flex-wrap items-center justify-center gap-x-1 border-t pt-4">
    <SyncConfig variant="ghost" size="sm" className="text-muted-foreground">
      Тохиргоо татах
    </SyncConfig>
    <AddPos />
    <Button
      Component="a"
      variant="ghost"
      size="sm"
      className="text-muted-foreground"
      href={settingsUrl}
      target="_blank"
    >
      erxes тохиргоо
    </Button>
  </div>
);

/** Email and till password; the hub checks them against the POS's cashiers. */
export const Login = () => {
  const config = useAtomValue(configAtom);
  const posId = useAtomValue(currentPosIdAtom);
  const setToken = useSetAtom(sessionTokenAtom);
  const queryClient = useQueryClient();
  const form = useForm<Credentials>({ resolver: zodResolver(FormSchema) });

  const login = useMutation(
    orpc.auth.login.mutationOptions({
      onError: ({ message }) => onError(message),
      onSuccess: async ({ token }) => {
        setToken(token);
        await queryClient.invalidateQueries({ queryKey: orpc.auth.key() });
      },
    }),
  );

  return (
    <>
      <ChooseConfig />
      {config && posId && (
        <Form {...form}>
          <form
            onSubmit={(event) =>
              void form.handleSubmit((data) => login.mutate({ ...data, posId }))(event)
            }
            className="space-y-4"
          >
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Имэйл</FormLabel>
                  <FormControl>
                    <Input placeholder="cashier@erxes.io" {...field} value={field.value ?? ''} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="password"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Нууц үг</FormLabel>
                  <FormControl>
                    <PasswordInput field={field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button
              type="submit"
              className="h-12 w-full rounded-lg text-base font-bold"
              loading={login.isPending}
            >
              Нэвтрэх
            </Button>
          </form>

          <LoginLinks settingsUrl={config.settingsUrl} />
        </Form>
      )}
    </>
  );
};
