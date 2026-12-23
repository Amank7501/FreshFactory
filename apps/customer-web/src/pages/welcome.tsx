import { updateCustomerSchema } from '@freshfactory/contracts';
import {
  apiSend,
  Button,
  CheckboxField,
  Notice,
  safePath,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useQueryClient } from '@tanstack/react-query';
import { Link, Navigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import { isComplete, meKey, useCustomer, usePublicConfig } from '../session.js';

const schema = updateCustomerSchema.extend({
  terms: z.literal('on', 'Accept the terms and privacy notice to continue.'),
});

export function WelcomePage() {
  const customer = useCustomer();
  const config = usePublicConfig();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const form = useForm(schema, async ({ name, phone }) => {
    await apiSend('PATCH', '/me', { name, phone });
    await apiSend('POST', '/me/consents', { termsVersion: config.data?.termsVersion });
    await queryClient.invalidateQueries({ queryKey: meKey });
  });

  if (isComplete(customer)) return <Navigate to={safePath(params.get('next'))} replace />;
  return (
    <div className="mx-auto max-w-sm">
      <h1 className="text-2xl font-bold">Your details</h1>
      <p className="mt-2 text-muted-foreground">We use these only for your deliveries.</p>
      <form {...form.formProps} className="mt-6 space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextField
          label="Name"
          name="name"
          autoComplete="name"
          defaultValue={customer.name}
          error={form.errors.name}
        />
        <TextField
          label="Mobile number"
          name="phone"
          type="tel"
          autoComplete="tel"
          defaultValue={customer.phone ?? ''}
          hint="So the delivery partner can reach you."
          error={form.errors.phone}
        />
        <CheckboxField
          name="terms"
          error={form.errors.terms}
          label={
            <>
              I accept the{' '}
              <Link to="/terms" target="_blank" className="font-medium text-primary underline">
                terms
              </Link>{' '}
              and{' '}
              <Link to="/privacy" target="_blank" className="font-medium text-primary underline">
                privacy notice
              </Link>
            </>
          }
        />
        <Button type="submit" className="w-full" disabled={form.isSubmitting || !config.data}>
          {form.isSubmitting ? 'Saving' : 'Continue'}
        </Button>
      </form>
    </div>
  );
}
