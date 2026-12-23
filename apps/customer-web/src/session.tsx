import { customerSchema, publicConfigSchema, type Customer } from '@freshfactory/contracts';
import { apiGet, getSignedIn, LoadError, Loading } from '@freshfactory/ui';
import { useQuery } from '@tanstack/react-query';
import { Navigate, Outlet, useLocation, useOutletContext } from 'react-router';

export const meKey = ['me'];

export const useMe = () =>
  useQuery({
    queryKey: meKey,
    queryFn: ({ signal }) => getSignedIn('/me', customerSchema, signal),
  });

export const usePublicConfig = () =>
  useQuery({
    queryKey: ['config'],
    queryFn: ({ signal }) => apiGet('/config', publicConfigSchema, signal),
  });

export const isComplete = (customer: Customer) =>
  Boolean(customer.name && customer.phone && customer.termsAccepted);

/** Lets a signed-in customer through, and sends new customers to finish their details first. */
export function RequireCustomer({ allowIncomplete = false }: { allowIncomplete?: boolean }) {
  const me = useMe();
  const location = useLocation();
  const next = encodeURIComponent(location.pathname + location.search);

  if (me.isPending) return <Loading />;
  if (me.isError) return <LoadError error={me.error} onRetry={() => void me.refetch()} />;
  if (!me.data) return <Navigate to={`/login?next=${next}`} replace />;
  if (!allowIncomplete && !isComplete(me.data)) {
    return <Navigate to={`/welcome?next=${next}`} replace />;
  }
  return <Outlet context={me.data} />;
}

export const useCustomer = () => useOutletContext<Customer>();
