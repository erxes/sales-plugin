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
import { orpc } from '@/lib/orpc';

const FormSchema = z.object({
  token: z.string({ error: 'Please enter a token to init.' }).min(8),
});

/** The hub's first run: the POS token erxes showed. */
export const ConfigsFetch = () => {
  const queryClient = useQueryClient();
  const form = useForm<z.infer<typeof FormSchema>>({ resolver: zodResolver(FormSchema) });

  const configsFetch = useMutation(
    orpc.configs.fetch.mutationOptions({
      onError: (error) => toast({ description: error.message, variant: 'destructive' }),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: orpc.configs.key() }),
    }),
  );

  return (
    <Form {...form}>
      <form
        className="w-80 space-y-3"
        onSubmit={(event) => void form.handleSubmit((data) => configsFetch.mutate(data))(event)}
      >
        <FormField
          control={form.control}
          name="token"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Token</FormLabel>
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
          Init
        </Button>
      </form>
    </Form>
  );
};
