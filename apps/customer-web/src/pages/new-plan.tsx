import {
  addDays,
  businessDate,
  createSubscriptionSchema,
  formatPaise,
  formatQuantity,
  publicProductSchema,
  subscriptionSchema,
} from '@freshfactory/contracts';
import {
  ApiError,
  apiGet,
  apiSend,
  LoadError,
  Loading,
  SelectField,
  TextField,
} from '@freshfactory/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { PlanForm } from '../plan-form.js';
import { usePublicConfig } from '../session.js';
import { NotFoundPage } from './not-found.js';

export function NewPlanPage() {
  const { slug = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const config = usePublicConfig();
  const [requestKey] = useState(() => crypto.randomUUID());
  const [packId, setPackId] = useState('');
  const product = useQuery({
    queryKey: ['products', slug],
    queryFn: ({ signal }) =>
      apiGet(`/catalogue/products/${encodeURIComponent(slug)}`, publicProductSchema, signal),
  });
  if (product.isPending || config.isPending) return <Loading />;
  if (config.isError) {
    return <LoadError error={config.error} onRetry={() => void config.refetch()} />;
  }
  if (product.isError) {
    if (product.error instanceof ApiError && product.error.status === 404) return <NotFoundPage />;
    return <LoadError error={product.error} onRetry={() => void product.refetch()} />;
  }
  const { name, packs, unit } = product.data;
  const pack = packs.find((p) => p.id === packId) ?? packs[0];
  if (!config.data.subscriptions || !pack) return <NotFoundPage />;

  const tomorrow = addDays(businessDate(new Date()), 1);
  return (
    <>
      <h1 className="text-2xl font-bold">{name}, delivered regularly</h1>
      <div className="mt-6">
        <SelectField
          label="Pack size"
          value={pack.id}
          onChange={(event) => setPackId(event.target.value)}
        >
          {packs.map((p) => (
            <option key={p.id} value={p.id}>
              {formatQuantity(p.size, unit)}, {formatPaise(p.pricePaise)}
            </option>
          ))}
        </SelectField>
      </div>
      <PlanForm
        schema={createSubscriptionSchema}
        initial={{ weekdays: [0, 1, 2, 3, 4, 5, 6] }}
        pricePaise={pack.pricePaise}
        extra={{ requestKey, packId: pack.id }}
        submitLabel="Start plan"
        onClose={() => void navigate(`/products/${slug}`)}
        onSave={async (values) => {
          const plan = subscriptionSchema.parse(await apiSend('POST', '/subscriptions', values));
          queryClient.setQueryData(['plans', plan.id], plan);
          void queryClient.invalidateQueries({ queryKey: ['plans'], exact: true });
          await navigate(`/plans/${plan.id}`, { replace: true });
        }}
      >
        {(errors) => (
          <TextField
            label="Start from"
            name="startDate"
            type="date"
            min={tomorrow}
            defaultValue={tomorrow}
            hint="If orders have closed for this day, deliveries start on the next one."
            error={errors.startDate}
          />
        )}
      </PlanForm>
    </>
  );
}
