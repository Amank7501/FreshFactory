import { emailSchema, staffPasswordSchema } from '@freshfactory/contracts';
import { apiSend, Button, Notice, TextField, useForm } from '@freshfactory/ui';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { useLinkToken } from '../use-link-token.js';

const emailFormSchema = z.object({ email: emailSchema });
const passwordFormSchema = z.object({ newPassword: staffPasswordSchema });

export function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const form = useForm(emailFormSchema, async ({ email }) => {
    await apiSend('POST', '/auth/staff/request-password-reset', { email });
    setSent(true);
  });
  return (
    <>
      <h1 className="text-2xl font-bold">Reset your password</h1>
      {sent ? (
        <div className="mt-6">
          <Notice>If that email has a staff account, a reset link is on its way.</Notice>
        </div>
      ) : (
        <form {...form.formProps} className="mt-6 space-y-5">
          {form.formError && <Notice kind="error">{form.formError}</Notice>}
          <TextField
            label="Email"
            name="email"
            type="email"
            autoComplete="username"
            error={form.errors.email}
          />
          <Button type="submit" className="w-full" disabled={form.isSubmitting}>
            {form.isSubmitting ? 'Sending' : 'Email me a link'}
          </Button>
        </form>
      )}
      <Link
        to="/login"
        className="mt-4 inline-block py-2 text-sm font-semibold text-primary underline"
      >
        Back to sign in
      </Link>
    </>
  );
}

export function ResetPasswordPage() {
  const token = useLinkToken();
  const navigate = useNavigate();
  const form = useForm(passwordFormSchema, async ({ newPassword }) => {
    await apiSend('POST', '/auth/staff/reset-password', { token, newPassword });
    await navigate('/login', { state: { notice: 'Your password is changed. Sign in with it.' } });
  });
  if (!token) {
    return <Notice kind="error">This link is not complete. Open it again from your email.</Notice>;
  }
  return (
    <>
      <h1 className="text-2xl font-bold">Choose a new password</h1>
      <form {...form.formProps} className="mt-6 space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextField
          label="New password"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          hint="At least 12 characters."
          error={form.errors.newPassword}
        />
        <Button type="submit" className="w-full" disabled={form.isSubmitting}>
          {form.isSubmitting ? 'Saving' : 'Save password'}
        </Button>
      </form>
    </>
  );
}
