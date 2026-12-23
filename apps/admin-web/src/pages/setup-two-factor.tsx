import { apiSend, Button, Notice, TextField, useForm } from '@freshfactory/ui';
import { useQueryClient } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { useState } from 'react';
import { Navigate } from 'react-router';
import { z } from 'zod';
import { meKey, useSignOut, useStaff } from '../session.js';

const setupSchema = z.object({ totpURI: z.string(), backupCodes: z.array(z.string()) });
type Setup = z.infer<typeof setupSchema>;

export function SetupTwoFactorPage() {
  const staff = useStaff();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [isVerified, setIsVerified] = useState(false);

  if (setup && isVerified) return <BackupCodes codes={setup.backupCodes} />;
  if (setup) return <ScanStep uri={setup.totpURI} onVerified={() => setIsVerified(true)} />;
  if (staff.twoFactorEnabled) return <Navigate to="/" replace />;
  return <PasswordStep onReady={setSetup} />;
}

function PasswordStep({ onReady }: { onReady: (setup: Setup) => void }) {
  const signOut = useSignOut();
  const form = useForm(
    z.object({ password: z.string().min(1, 'Enter your password.') }),
    async ({ password }) => {
      onReady(
        setupSchema.parse(await apiSend('POST', '/auth/staff/two-factor/enable', { password })),
      );
    },
  );
  return (
    <>
      <h1 className="text-2xl font-bold">Set up two-step verification</h1>
      <p className="mt-2 text-muted-foreground">
        Every staff account needs it. Install an authenticator app on your phone, such as Google
        Authenticator, then confirm your password.
      </p>
      <form {...form.formProps} className="mt-6 space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          error={form.errors.password}
        />
        <Button type="submit" className="w-full" disabled={form.isSubmitting}>
          {form.isSubmitting ? 'Checking' : 'Continue'}
        </Button>
      </form>
      <Button variant="ghost" className="mt-4 px-0" onClick={() => void signOut()}>
        Sign out
      </Button>
    </>
  );
}

function ScanStep({ uri, onVerified }: { uri: string; onVerified: () => void }) {
  const form = useForm(
    z.object({
      code: z
        .string()
        .trim()
        .regex(/^\d{6}$/, 'Enter the 6-digit code.'),
    }),
    async ({ code }) => {
      await apiSend('POST', '/auth/staff/two-factor/verify-totp', { code });
      onVerified();
    },
  );
  return (
    <>
      <h1 className="text-2xl font-bold">Scan this with your app</h1>
      <div className="mt-6 w-fit rounded-lg border border-border bg-white p-4">
        <QRCodeSVG value={uri} size={192} title="Setup code for your authenticator app" />
      </div>
      <p className="mt-4 text-sm text-muted-foreground">
        Cannot scan it? Enter this key in the app:{' '}
        <code className="font-medium break-all text-foreground">
          {new URL(uri).searchParams.get('secret')}
        </code>
      </p>
      <form {...form.formProps} className="mt-6 space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextField
          label="Code shown in the app"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          error={form.errors.code}
        />
        <Button type="submit" className="w-full" disabled={form.isSubmitting}>
          {form.isSubmitting ? 'Checking' : 'Turn on'}
        </Button>
      </form>
    </>
  );
}

function BackupCodes({ codes }: { codes: string[] }) {
  const queryClient = useQueryClient();
  const [isDone, setIsDone] = useState(false);
  if (isDone) return <Navigate to="/" replace />;
  return (
    <>
      <h1 className="text-2xl font-bold">Save your backup codes</h1>
      <p className="mt-2 text-muted-foreground">
        If you lose your phone, each code lets you sign in once. They are not shown again, so keep
        them somewhere safe.
      </p>
      <ul className="mt-6 grid grid-cols-2 gap-2 rounded-lg border border-border bg-card p-4 font-mono text-sm">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <Button
        className="mt-6 w-full"
        onClick={() =>
          void queryClient.invalidateQueries({ queryKey: meKey }).then(() => setIsDone(true))
        }
      >
        I have saved them
      </Button>
    </>
  );
}
