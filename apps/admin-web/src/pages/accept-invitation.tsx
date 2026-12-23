import {
  acceptInvitationSchema,
  invitationPreviewSchema,
  staffRoleLabels,
} from '@freshfactory/contracts';
import { apiSend, Button, LoadError, Loading, Notice, TextField, useForm } from '@freshfactory/ui';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { useLinkToken } from '../use-link-token.js';

const schema = acceptInvitationSchema.omit({ token: true });

export function AcceptInvitationPage() {
  const token = useLinkToken();
  const navigate = useNavigate();
  const invitation = useQuery({
    queryKey: ['invitation', token],
    enabled: token !== null,
    retry: false,
    queryFn: async () =>
      invitationPreviewSchema.parse(await apiSend('POST', '/staff-invitations/preview', { token })),
  });
  const form = useForm(schema, async (values) => {
    await apiSend('POST', '/staff-invitations/accept', { token, ...values });
    await navigate('/login', { state: { notice: 'Your account is ready. Sign in to continue.' } });
  });

  if (!token) {
    return <Notice kind="error">This link is not complete. Open it again from your email.</Notice>;
  }
  if (invitation.isPending) return <Loading />;
  if (invitation.isError) {
    return <LoadError error={invitation.error} onRetry={() => void invitation.refetch()} />;
  }
  return (
    <>
      <h1 className="text-2xl font-bold">Set up your account</h1>
      <p className="mt-2 text-muted-foreground">
        You are joining as {staffRoleLabels[invitation.data.role]}.
      </p>
      <form {...form.formProps} className="mt-6 space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextField label="Email" value={invitation.data.email} autoComplete="username" readOnly />
        <TextField label="Your name" name="name" autoComplete="name" error={form.errors.name} />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          hint="At least 12 characters."
          error={form.errors.password}
        />
        <Button type="submit" className="w-full" disabled={form.isSubmitting}>
          {form.isSubmitting ? 'Creating account' : 'Create account'}
        </Button>
      </form>
    </>
  );
}
