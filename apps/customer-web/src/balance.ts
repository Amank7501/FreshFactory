import { balanceSchema } from '@freshfactory/contracts';
import { apiGet } from '@freshfactory/ui';
import { useQuery } from '@tanstack/react-query';

export const balanceKey = ['balance'];

export const useBalance = () =>
  useQuery({
    queryKey: balanceKey,
    queryFn: ({ signal }) => apiGet('/balance', balanceSchema, signal),
  });
