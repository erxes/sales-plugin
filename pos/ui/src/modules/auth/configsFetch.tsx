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
  className,
  onAdded,
}: {
  submit: string;
  className?: string;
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
              <FormLabel>POS токен</FormLabel>
              <FormControl>
                <Input placeholder="token" {...field} value={field.value ?? ''} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button
          type="submit"
          className="w-full font-bold uppercase"
          loading={configsFetch.isPending}
        >
          {submit}
        </Button>
      </form>
    </Form>
  );
};

/** The hub's first run: the POS token erxes showed. */
export const ConfigsFetch = () => <TokenForm submit="Холбох" className="w-80" />;
