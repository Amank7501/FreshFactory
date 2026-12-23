import {
  adminZoneSchema,
  deliverySettingsSchema,
  formatMinutes,
  hasPermission,
  listOf,
} from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  buttonVariants,
  LoadError,
  Loading,
  Notice,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { useStaff } from '../session.js';

export const zonesKey = ['zones'];
const settingsKey = ['delivery-settings'];

export function DeliveryPage() {
  const canManage = hasPermission(useStaff().role, 'delivery.manage');
  const zones = useQuery({
    queryKey: zonesKey,
    queryFn: ({ signal }) => apiGet('/admin/zones', listOf(adminZoneSchema), signal),
  });
  if (zones.isPending) return <Loading />;
  if (zones.isError) return <LoadError error={zones.error} onRetry={() => void zones.refetch()} />;
  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Delivery areas</h1>
        {canManage && (
          <Link to="/delivery/new" className={buttonVariants()}>
            Add area
          </Link>
        )}
      </div>
      {zones.data.items.length === 0 ? (
        <p className="mt-6 text-muted-foreground">
          No areas yet. Customers see that you do not deliver to them until you add one.
        </p>
      ) : (
        <ul className="mt-6 divide-y divide-border border-y border-border">
          {zones.data.items.map((zone) => (
            <li key={zone.id} className="py-4">
              <Link to={`/delivery/${zone.id}`} className="font-semibold text-primary underline">
                {zone.name}
              </Link>
              {!zone.active && <span className="text-muted-foreground"> (off)</span>}
              <p className="text-sm break-words text-muted-foreground">
                {zone.pincodes.join(', ') || 'No pincodes'}
              </p>
              <p className="text-sm">
                {zone.slots
                  .filter((slot) => slot.active)
                  .map(
                    (s) =>
                      `${s.name}, ${formatMinutes(s.startMinute)} to ${formatMinutes(s.endMinute)}`,
                  )
                  .join('; ') || 'No open slots'}
              </p>
            </li>
          ))}
        </ul>
      )}
      {canManage && <BookingWindow />}
    </>
  );
}

function BookingWindow() {
  const queryClient = useQueryClient();
  const settings = useQuery({
    queryKey: settingsKey,
    queryFn: ({ signal }) => apiGet('/admin/delivery-settings', deliverySettingsSchema, signal),
  });
  const [saved, setSaved] = useState(false);
  const form = useForm(deliverySettingsSchema, async (values) => {
    setSaved(false);
    await apiSend('PUT', '/admin/delivery-settings', values);
    await queryClient.invalidateQueries({ queryKey: settingsKey });
    setSaved(true);
  });
  if (!settings.data) return null;
  return (
    <section className="mt-12 max-w-sm" aria-labelledby="window-heading">
      <h2 id="window-heading" className="text-lg font-semibold">
        Dates shown to customers
      </h2>
      <form {...form.formProps} className="mt-4 space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        {saved && <Notice>Saved.</Notice>}
        <TextField
          label="Days ahead"
          name="bookingWindowDays"
          type="number"
          min={1}
          max={30}
          defaultValue={settings.data.bookingWindowDays}
          error={form.errors.bookingWindowDays}
        />
        <Button type="submit" variant="outline" disabled={form.isSubmitting}>
          Save days
        </Button>
      </form>
    </section>
  );
}
