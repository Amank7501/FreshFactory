import { updateCustomerSchema } from '@freshfactory/contracts';
import { apiSend, Button, messageOf, Notice, TextField, useForm } from '@freshfactory/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useBalance } from '../balance.js';
import { meKey, useCustomer, usePublicConfig } from '../session.js';

export function AccountPage() {
  const customer = useCustomer();
  const config = usePublicConfig();
  // Money already in a balance stays reachable when plans are switched off.
  const hasPlans = config.data?.subscriptions != null;
  const balance = useBalance();
  const hasBalance = hasPlans || (balance.data?.entries.length ?? 0) > 0;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [saved, setSaved] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const form = useForm(updateCustomerSchema, async (values) => {
    setSaved(false);
    await apiSend('PATCH', '/me', values);
    await queryClient.invalidateQueries({ queryKey: meKey });
    setSaved(true);
  });

  const signOut = async (path: 'sign-out' | 'revoke-sessions') => {
    try {
      await apiSend('POST', `/auth/customer/${path}`);
      await navigate('/', { replace: true });
      queryClient.setQueryData(meKey, null);
      // Removes this person's data from memory before anyone else signs in. The entry above stays,
      // because removing it would leave the menu showing the signed-in links.
      queryClient.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== meKey[0] });
    } catch (error) {
      setSignOutError(messageOf(error));
    }
  };

  return (
    <>
      <h1 className="text-2xl font-bold">Account</h1>
      <nav aria-label="Account" className="mt-4 flex flex-wrap gap-x-6 gap-y-2">
        {[
          ['/addresses', 'Addresses'],
          ['/orders', 'Your orders'],
          ...(hasBalance
            ? [
                ['/plans', 'Plans'],
                ['/balance', 'Balance'],
              ]
            : []),
          ['/messages', 'Messages'],
          ['/support', 'Support'],
        ].map(([to = '', label]) => (
          <Link key={to} to={to} className="font-semibold text-primary underline">
            {label}
          </Link>
        ))}
      </nav>
      <form {...form.formProps} className="mt-6 space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        {saved && <Notice>Your details are saved.</Notice>}
        <TextField label="Email" value={customer.email} readOnly disabled />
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
          error={form.errors.phone}
        />
        <Button type="submit" disabled={form.isSubmitting}>
          {form.isSubmitting ? 'Saving' : 'Save changes'}
        </Button>
      </form>
      <section className="mt-10 border-t border-border pt-6" aria-labelledby="sign-out-heading">
        <h2 id="sign-out-heading" className="text-lg font-semibold">
          Sign out
        </h2>
        {signOutError && <Notice kind="error">{signOutError}</Notice>}
        <div className="mt-4 flex flex-wrap gap-3">
          <Button variant="outline" onClick={() => void signOut('sign-out')}>
            Sign out
          </Button>
          <Button variant="outline" onClick={() => void signOut('revoke-sessions')}>
            Sign out of all devices
          </Button>
        </div>
      </section>
    </>
  );
}
