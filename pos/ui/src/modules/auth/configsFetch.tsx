import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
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
import { toast } from '@/components/ui/use-toast';
import { cn } from '@/lib/utils';
import { orpc } from '@/lib/orpc';

const FormSchema = z.object({
  token: z.string({ error: 'Please enter a token to init.' }).min(8),
});

/**
 * The token erxes showed for a POS, which sets the hub up for it; `onAdded` gets the POS once
 * the hub has pulled it and lists it.
 */
export const TokenForm = ({
  submit,
  label = 'POS токен',
  className,
  buttonClassName = 'font-bold uppercase',
  onAdded,
}: {
  submit: string;
  label?: string;
  className?: string;
  buttonClassName?: string;
  onAdded?: (pos: { id: string; name: string }) => void;
}) => {
  const queryClient = useQueryClient();
  const form = useForm<z.infer<typeof FormSchema>>({ resolver: zodResolver(FormSchema) });

  const configsFetch = useMutation(
    orpc.configs.fetch.mutationOptions({
      onError: (error) => toast({ description: error.message, variant: 'destructive' }),
      onSuccess: async (pos) => {
        await queryClient.invalidateQueries({ queryKey: orpc.configs.key() });
        onAdded?.(pos);
      },
    }),
  );

  return (
    <Form {...form}>
      <form
        className={cn('space-y-3', className)}
        onSubmit={(event) => void form.handleSubmit((data) => configsFetch.mutate(data))(event)}
      >
        <FormField
          control={form.control}
          name="token"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{label}</FormLabel>
              <FormControl>
                <Input placeholder="token" {...field} value={field.value ?? ''} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button
          type="submit"
          className={cn('w-full', buttonClassName)}
          loading={configsFetch.isPending}
        >
          {submit}
        </Button>
      </form>
    </Form>
  );
};

/** The hub's first run, as erxes 3.0's card: the POS token erxes showed. */
export const ConfigsFetch = () => (
  <div className="flex h-screen items-center justify-center bg-muted p-4">
    <div className="w-full max-w-sm rounded-2xl bg-background p-8 shadow-xl">
      <TokenForm submit="Init" label="Token" buttonClassName="h-11 font-semibold" />
    </div>
  </div>
);
