import {
  createTicketSchema,
  orderLinkSchema,
  orderSchema,
  ticketTypeLabels,
  ticketTypes,
} from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  LoadError,
  Loading,
  Notice,
  SelectField,
  TextAreaField,
  useForm,
} from '@freshfactory/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';

export function ReportPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const order = useQuery({
    queryKey: ['orders', id],
    queryFn: ({ signal }) => apiGet(`/orders/${encodeURIComponent(id)}`, orderSchema, signal),
  });
  const form = useForm(
    createTicketSchema,
    async (values) => {
      const ticket = orderLinkSchema.parse(await apiSend('POST', '/tickets', values));
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['tickets'] });
      await navigate(`/support/${ticket.id}`, { replace: true, state: { justSent: true } });
    },
    (values) => ({ ...values, orderId: id }),
  );
  if (order.isPending) return <Loading />;
  if (!order.data) return <LoadError error={order.error} onRetry={() => void order.refetch()} />;
  return (
    <>
      <Link to={`/orders/${id}`} className="text-sm font-semibold text-primary underline">
        Order {order.data.number}
      </Link>
      <h1 className="mt-3 text-2xl font-bold">Report a problem</h1>
      <form {...form.formProps} className="mt-6 space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <SelectField label="What went wrong?" name="type" defaultValue="" error={form.errors.type}>
          <option value="" disabled>
            Choose one
          </option>
          {ticketTypes.map((type) => (
            <option key={type} value={type}>
              {ticketTypeLabels[type]}
            </option>
          ))}
        </SelectField>
        <TextAreaField
          label="Tell us more"
          name="text"
          rows={5}
          hint="You can add photos after sending."
          error={form.errors.text}
        />
        <Button type="submit" className="w-full" disabled={form.isSubmitting}>
          {form.isSubmitting ? 'Sending' : 'Send'}
        </Button>
      </form>
    </>
  );
}
