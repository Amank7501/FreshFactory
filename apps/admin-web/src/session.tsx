import { hasPermission, staffSchema, type Permission, type Staff } from '@freshfactory/contracts';
import { apiSend, getSignedIn, LoadError, Loading, Notice } from '@freshfactory/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, Outlet, useNavigate, useOutletContext } from 'react-router';

export const meKey = ['staff', 'me'];

export const useMe = () =>
  useQuery({
    queryKey: meKey,
    queryFn: ({ signal }) => getSignedIn('/staff/me', staffSchema, signal),
  });

export function RequireStaff({
  allowWithoutTwoFactor = false,
}: {
  allowWithoutTwoFactor?: boolean;
}) {
  const me = useMe();
  if (me.isPending) return <Loading />;
  if (me.isError) return <LoadError error={me.error} onRetry={() => void me.refetch()} />;
  if (!me.data) return <Navigate to="/login" replace />;
  if (!me.data.twoFactorEnabled && !allowWithoutTwoFactor)
    return <Navigate to="/setup-2fa" replace />;
  return <Outlet context={me.data} />;
}

export const useStaff = () => useOutletContext<Staff>();

/** Hides pages a role cannot use. The API makes the real decision. */
export function RequirePermission({ permission }: { permission: Permission }) {
  const staff = useStaff();
  if (!hasPermission(staff.role, permission)) {
    return <Notice kind="error">Your role does not allow this page.</Notice>;
  }
  return <Outlet context={staff} />;
}

export function useSignOut() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return async () => {
    await apiSend('POST', '/auth/staff/sign-out');
    await navigate('/login', { replace: true });
    queryClient.setQueryData(meKey, null);
    // Removes this person's data from memory before anyone else signs in.
    queryClient.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== meKey[0] });
  };
}
