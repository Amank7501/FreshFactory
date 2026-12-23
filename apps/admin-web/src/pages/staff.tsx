import {
  createInvitationSchema,
  invitationSchema,
  listOf,
  resetTwoFactorSchema,
  staffRoleLabels,
  staffRoles,
  staffSchema,
  updateStaffSchema,
  type Staff,
} from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  Dialog,
  LoadError,
  Loading,
  messageOf,
  Notice,
  SelectField,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { meKey, useStaff } from '../session.js';

const staffKey = ['staff', 'list'];
const invitationsKey = ['staff', 'invitations'];
type Action = { staff: Staff; kind: 'role' | 'active' | 'reset' };

const RoleOptions = () =>
  staffRoles.map((role) => (
    <option key={role} value={role}>
      {staffRoleLabels[role]}
    </option>
  ));

export function StaffPage() {
  const me = useStaff();
  const staff = useQuery({
    queryKey: staffKey,
    queryFn: ({ signal }) => apiGet('/staff', listOf(staffSchema), signal),
  });
  const [isInviting, setIsInviting] = useState(false);
  const [action, setAction] = useState<Action | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (staff.isPending) return <Loading />;
  if (staff.isError) return <LoadError error={staff.error} onRetry={() => void staff.refetch()} />;
  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Staff</h1>
        <Button onClick={() => setIsInviting(true)}>Invite staff</Button>
      </div>
      <div className="mt-6 space-y-6">
        {notice && <Notice>{notice}</Notice>}
        <Invitations />
        <div className="overflow-x-auto">
          <table className="w-full min-w-2xl text-left text-sm">
            <thead className="border-b border-border text-muted-foreground">
              <tr>
                <th className="py-3 pr-4 font-medium">Name</th>
                <th className="py-3 pr-4 font-medium">Role</th>
                <th className="py-3 pr-4 font-medium">Status</th>
                <th className="py-3 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {staff.data.items.map((person) => (
                <tr key={person.id}>
                  <td className="py-3 pr-4">
                    <span className="font-medium">{person.name}</span>
                    {person.id === me.id && ' (you)'}
                    <span className="block text-muted-foreground">{person.email}</span>
                  </td>
                  <td className="py-3 pr-4">{staffRoleLabels[person.role]}</td>
                  <td className="py-3 pr-4">
                    {!person.active
                      ? 'Deactivated'
                      : person.twoFactorEnabled
                        ? 'Active'
                        : 'Needs 2FA setup'}
                  </td>
                  <td className="py-1">
                    <div className="flex justify-end gap-4">
                      <Button
                        variant="ghost"
                        className="px-0"
                        aria-label={`Change role of ${person.name}`}
                        onClick={() => setAction({ staff: person, kind: 'role' })}
                      >
                        Change role
                      </Button>
                      {person.id !== me.id && person.twoFactorEnabled && (
                        <Button
                          variant="ghost"
                          className="px-0"
                          aria-label={`Reset 2FA of ${person.name}`}
                          onClick={() => setAction({ staff: person, kind: 'reset' })}
                        >
                          Reset 2FA
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        className="px-0"
                        aria-label={`${person.active ? 'Deactivate' : 'Reactivate'} ${person.name}`}
                        onClick={() => setAction({ staff: person, kind: 'active' })}
                      >
                        {person.active ? 'Deactivate' : 'Reactivate'}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {isInviting && (
        <InviteDialog
          onClose={() => setIsInviting(false)}
          onSent={(email) => setNotice(`Invitation sent to ${email}.`)}
        />
      )}
      {action && <ActionDialog action={action} onClose={() => setAction(null)} />}
    </>
  );
}

function Invitations() {
  const queryClient = useQueryClient();
  const invitations = useQuery({
    queryKey: invitationsKey,
    queryFn: ({ signal }) => apiGet('/staff-invitations', listOf(invitationSchema), signal),
  });
  const cancel = useMutation({
    mutationFn: (id: string) => apiSend('DELETE', `/staff-invitations/${id}`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: invitationsKey }),
  });
  if (invitations.isError) return <Notice kind="error">{messageOf(invitations.error)}</Notice>;
  if (!invitations.data?.items.length) return null;
  return (
    <section aria-labelledby="invitations-heading">
      <h2 id="invitations-heading" className="font-semibold">
        Waiting to join
      </h2>
      {cancel.isError && <Notice kind="error">{messageOf(cancel.error)}</Notice>}
      <ul className="mt-2 divide-y divide-border border-y border-border text-sm">
        {invitations.data.items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center justify-between gap-x-4 py-1">
            <span>
              {item.email}, {staffRoleLabels[item.role]}
              <span className="text-muted-foreground">
                {' '}
                until{' '}
                {new Date(item.expiresAt).toLocaleString('en-IN', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </span>
            </span>
            <Button
              variant="ghost"
              className="px-0"
              disabled={cancel.isPending}
              aria-label={`Cancel invitation for ${item.email}`}
              onClick={() => cancel.mutate(item.id)}
            >
              Cancel
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function InviteDialog({
  onClose,
  onSent,
}: {
  onClose: () => void;
  onSent: (email: string) => void;
}) {
  const queryClient = useQueryClient();
  const form = useForm(createInvitationSchema, async (values) => {
    await apiSend('POST', '/staff-invitations', values);
    await queryClient.invalidateQueries({ queryKey: invitationsKey });
    onSent(values.email);
    onClose();
  });
  return (
    <Dialog title="Invite staff" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextField label="Email" name="email" type="email" error={form.errors.email} />
        <SelectField label="Role" name="role" defaultValue="SUPPORT" error={form.errors.role}>
          <RoleOptions />
        </SelectField>
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            {form.isSubmitting ? 'Sending' : 'Send invitation'}
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

function ActionDialog({
  action: { staff, kind },
  onClose,
}: {
  action: Action;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const text = {
    role: {
      title: `Change role of ${staff.name}`,
      button: 'Change role',
      note: 'They will need to sign in again.',
    },
    reset: {
      title: `Reset 2FA of ${staff.name}`,
      button: 'Reset 2FA',
      note: 'Do this only after confirming who is asking. They are signed out and set it up again.',
    },
    active: staff.active
      ? {
          title: `Deactivate ${staff.name}`,
          button: 'Deactivate',
          note: 'They are signed out at once and cannot sign in.',
        }
      : {
          title: `Reactivate ${staff.name}`,
          button: 'Reactivate',
          note: 'They can sign in again with their old password.',
        },
  }[kind];

  const form = useForm(
    kind === 'reset' ? resetTwoFactorSchema : updateStaffSchema,
    async (values) => {
      if (kind === 'reset') await apiSend('POST', `/staff/${staff.id}/reset-2fa`, values);
      else await apiSend('PATCH', `/staff/${staff.id}`, values);
      onClose();
      await queryClient.invalidateQueries({ queryKey: staffKey });
      await queryClient.invalidateQueries({ queryKey: meKey });
    },
    (values) => (kind === 'active' ? { ...values, active: !staff.active } : values),
  );
  return (
    <Dialog title={text.title} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <p className="text-sm text-muted-foreground">{text.note}</p>
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        {kind === 'role' && (
          <SelectField label="Role" name="role" defaultValue={staff.role}>
            <RoleOptions />
          </SelectField>
        )}
        <TextField
          label="Reason"
          name="reason"
          hint="Saved in the audit log."
          error={form.errors.reason}
        />
        <DialogButtons onClose={onClose}>
          <Button
            type="submit"
            variant={kind === 'active' && staff.active ? 'destructive' : 'default'}
            disabled={form.isSubmitting}
          >
            {text.button}
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

function DialogButtons({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <div className="flex justify-end gap-3">
      <Button variant="outline" onClick={onClose}>
        Cancel
      </Button>
      {children}
    </div>
  );
}
