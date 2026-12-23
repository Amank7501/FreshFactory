import { emailSchema } from '@freshfactory/contracts';
import { apiSend, Button, messageOf, Notice, safePath, TextField, useForm } from '@freshfactory/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import { meKey, useMe, usePublicConfig } from '../session.js';

const RESEND_AFTER_SECONDS = 30;
const emailFormSchema = z.object({ email: emailSchema });
const codeFormSchema = z.object({
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit code.'),
});

const sendCode = (email: string) =>
  apiSend('POST', '/auth/customer/email-otp/send-verification-otp', { email, type: 'sign-in' });

export function LoginPage() {
  const me = useMe();
  const [params] = useSearchParams();
  const next = safePath(params.get('next'));
  const [email, setEmail] = useState<string | null>(null);

  if (me.data) return <Navigate to={next} replace />;
  return (
    <div className="mx-auto max-w-sm">
      {email ? (
        <CodeStep email={email} onChangeEmail={() => setEmail(null)} />
      ) : (
        <EmailStep next={next} googleFailed={params.has('error')} onSent={setEmail} />
      )}
    </div>
  );
}

function EmailStep({
  next,
  googleFailed,
  onSent,
}: {
  next: string;
  googleFailed: boolean;
  onSent: (email: string) => void;
}) {
  const config = usePublicConfig();
  const [googleError, setGoogleError] = useState<string | null>(
    googleFailed ? 'Google sign-in did not finish. Try again, or use an email code.' : null,
  );
  const form = useForm(emailFormSchema, async ({ email }) => {
    await sendCode(email);
    onSent(email);
  });

  const continueWithGoogle = async () => {
    setGoogleError(null);
    try {
      const { url } = z.object({ url: z.url() }).parse(
        await apiSend('POST', '/auth/customer/sign-in/social', {
          provider: 'google',
          callbackURL: next,
          errorCallbackURL: '/login',
        }),
      );
      window.location.assign(url);
    } catch (error) {
      setGoogleError(messageOf(error));
    }
  };

  return (
    <>
      <h1 className="text-2xl font-bold">Sign in or create an account</h1>
      <div className="mt-6 space-y-5">
        {googleError && <Notice kind="error">{googleError}</Notice>}
        {config.data?.googleLogin && (
          <>
            <Button variant="outline" className="w-full" onClick={() => void continueWithGoogle()}>
              Continue with Google
            </Button>
            <p className="text-center text-sm text-muted-foreground">or use an email code</p>
          </>
        )}
        <form {...form.formProps} className="space-y-5">
          {form.formError && <Notice kind="error">{form.formError}</Notice>}
          <TextField
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            error={form.errors.email}
          />
          <Button type="submit" className="w-full" disabled={form.isSubmitting}>
            {form.isSubmitting ? 'Sending code' : 'Email me a code'}
          </Button>
        </form>
      </div>
    </>
  );
}

function CodeStep({ email, onChangeEmail }: { email: string; onChangeEmail: () => void }) {
  const queryClient = useQueryClient();
  const [secondsLeft, setSecondsLeft] = useState(RESEND_AFTER_SECONDS);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const form = useForm(codeFormSchema, async ({ otp }) => {
    await apiSend('POST', '/auth/customer/sign-in/email-otp', { email, otp });
    await queryClient.invalidateQueries({ queryKey: meKey });
  });

  useEffect(() => {
    const timer = setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, []);

  const resend = async () => {
    setSecondsLeft(RESEND_AFTER_SECONDS);
    try {
      await sendCode(email);
      setResendMessage('We sent a new code. Earlier codes no longer work.');
    } catch (error) {
      setResendMessage(messageOf(error));
    }
  };

  return (
    <>
      <h1 className="text-2xl font-bold">Check your email</h1>
      <p className="mt-2 text-muted-foreground">
        We sent a 6-digit code to <strong className="break-all text-foreground">{email}</strong>.
      </p>
      <form {...form.formProps} className="mt-6 space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        {resendMessage && <Notice>{resendMessage}</Notice>}
        <TextField
          label="Code"
          name="otp"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          autoFocus
          className="text-lg tracking-[0.3em]"
          error={form.errors.otp}
        />
        <Button type="submit" className="w-full" disabled={form.isSubmitting}>
          {form.isSubmitting ? 'Signing in' : 'Sign in'}
        </Button>
      </form>
      <div className="mt-4 flex flex-wrap justify-between">
        <Button variant="ghost" className="px-0" onClick={onChangeEmail}>
          Use another email
        </Button>
        <Button
          variant="ghost"
          className="px-0"
          disabled={secondsLeft > 0}
          onClick={() => void resend()}
        >
          {secondsLeft > 0 ? `New code in ${secondsLeft}s` : 'Send a new code'}
        </Button>
      </div>
    </>
  );
}
