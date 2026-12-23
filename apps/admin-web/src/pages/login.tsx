import { emailSchema } from '@freshfactory/contracts';
import { apiSend, Button, Notice, TextField, useForm } from '@freshfactory/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import { z } from 'zod';
import { meKey, useMe } from '../session.js';

const passwordFormSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password.'),
});
const codeFormSchema = z.object({ code: z.string().trim().min(6, 'Enter the full code.') });

export function LoginPage() {
  const me = useMe();
  const [needsCode, setNeedsCode] = useState(false);
  if (me.data) return <Navigate to="/" replace />;
  return needsCode ? (
    <CodeStep onStartAgain={() => setNeedsCode(false)} />
  ) : (
    <PasswordStep onNeedsCode={() => setNeedsCode(true)} />
  );
}

function PasswordStep({ onNeedsCode }: { onNeedsCode: () => void }) {
  const queryClient = useQueryClient();
  const { state } = useLocation() as { state: { notice?: string } | null };
  const form = useForm(passwordFormSchema, async (values) => {
    const result = await apiSend('POST', '/auth/staff/sign-in/email', values);
    if (z.object({ twoFactorRedirect: z.literal(true) }).safeParse(result).success) onNeedsCode();
    else await queryClient.invalidateQueries({ queryKey: meKey });
  });
  return (
    <>
      <h1 className="text-2xl font-bold">Sign in</h1>
      <form {...form.formProps} className="mt-6 space-y-5">
        {state?.notice && <Notice>{state.notice}</Notice>}
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="username"
          error={form.errors.email}
        />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          error={form.errors.password}
        />
        <Button type="submit" className="w-full" disabled={form.isSubmitting}>
          {form.isSubmitting ? 'Signing in' : 'Sign in'}
        </Button>
      </form>
      <Link
        to="/forgot-password"
        className="mt-4 inline-block py-2 text-sm font-semibold text-primary underline"
      >
        Forgot password
      </Link>
    </>
  );
}

function CodeStep({ onStartAgain }: { onStartAgain: () => void }) {
  const queryClient = useQueryClient();
  const [useBackup, setUseBackup] = useState(false);
  const form = useForm(codeFormSchema, async ({ code }) => {
    const method = useBackup ? 'verify-backup-code' : 'verify-totp';
    await apiSend('POST', `/auth/staff/two-factor/${method}`, { code });
    await queryClient.invalidateQueries({ queryKey: meKey });
  });
  return (
    <>
      <h1 className="text-2xl font-bold">Two-step verification</h1>
      <form {...form.formProps} className="mt-6 space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextField
          key={useBackup ? 'backup' : 'app'}
          label={useBackup ? 'Backup code' : 'Code from your authenticator app'}
          name="code"
          inputMode={useBackup ? 'text' : 'numeric'}
          autoComplete="one-time-code"
          autoFocus
          hint={useBackup ? 'Each backup code works once.' : undefined}
          error={form.errors.code}
        />
        <Button type="submit" className="w-full" disabled={form.isSubmitting}>
          {form.isSubmitting ? 'Checking' : 'Continue'}
        </Button>
      </form>
      <div className="mt-4 flex flex-wrap justify-between">
        <Button variant="ghost" className="px-0" onClick={() => setUseBackup(!useBackup)}>
          {useBackup ? 'Use authenticator app' : 'Use a backup code'}
        </Button>
        <Button variant="ghost" className="px-0" onClick={onStartAgain}>
          Start again
        </Button>
      </div>
    </>
  );
}
