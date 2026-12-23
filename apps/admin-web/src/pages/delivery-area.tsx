import {
  addDays,
  adminZoneSchema,
  businessDate,
  formatDate,
  formatMinutes,
  hasPermission,
  minutesToTime,
  slotExceptionInputSchema,
  slotInputSchema,
  timeToMinutes,
  weekdayOf,
  zoneInputSchema,
  type AdminSlot,
  type AdminZone,
} from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  CheckboxField,
  cn,
  Dialog,
  LoadError,
  Loading,
  Notice,
  SelectField,
  TextAreaField,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { DialogButtons } from '../dialog-buttons.js';
import { toNumber } from '../numbers.js';
import { useStaff } from '../session.js';
import { weekdayNames, weekOrder } from '../weekdays.js';
import { zonesKey } from './delivery.js';

const CALENDAR_DAYS = 28;

function useSave() {
  const queryClient = useQueryClient();
  return async (...request: Parameters<typeof apiSend>): Promise<AdminZone> => {
    const zone = adminZoneSchema.parse(await apiSend(...request));
    queryClient.setQueryData([...zonesKey, zone.id], zone);
    void queryClient.invalidateQueries({ queryKey: zonesKey, exact: true });
    return zone;
  };
}

export function NewDeliveryAreaPage() {
  const navigate = useNavigate();
  return (
    <div className="max-w-xl">
      <h1 className="mb-6 text-2xl font-bold">Add delivery area</h1>
      <AreaForm onSaved={(zone) => void navigate(`/delivery/${zone.id}`, { replace: true })} />
    </div>
  );
}

export function DeliveryAreaPage() {
  const { id = '' } = useParams();
  const canManage = hasPermission(useStaff().role, 'delivery.manage');
  const [saved, setSaved] = useState(false);
  const query = useQuery({
    queryKey: [...zonesKey, id],
    queryFn: ({ signal }) =>
      apiGet(`/admin/zones/${encodeURIComponent(id)}`, adminZoneSchema, signal),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
  const zone = query.data;
  return (
    <>
      <Link to="/delivery" className="text-sm font-semibold text-primary underline">
        All delivery areas
      </Link>
      <h1 className="mt-3 text-2xl font-bold">{zone.name}</h1>
      <div className="mt-6 grid gap-12 lg:grid-cols-2">
        <Slots zone={zone} canManage={canManage} />
        <section aria-labelledby="area-heading">
          <h2 id="area-heading" className="mb-4 text-lg font-semibold">
            Area
          </h2>
          {canManage ? (
            <div className="space-y-5">
              {saved && <Notice>Area saved.</Notice>}
              <AreaForm key={zone.id} zone={zone} onSaved={() => setSaved(true)} />
            </div>
          ) : (
            <p className="break-words text-muted-foreground">
              {zone.active ? 'On' : 'Off'}. Pincodes: {zone.pincodes.join(', ') || 'none'}
            </p>
          )}
        </section>
      </div>
      {zone.slots.some((slot) => slot.active) && <Calendar zone={zone} />}
    </>
  );
}

function AreaForm({ zone, onSaved }: { zone?: AdminZone; onSaved: (zone: AdminZone) => void }) {
  const save = useSave();
  const form = useForm(
    zoneInputSchema,
    async (values) => {
      onSaved(
        zone
          ? await save('PATCH', `/admin/zones/${zone.id}`, values)
          : await save('POST', '/admin/zones', values),
      );
    },
    (values) => ({
      ...values,
      active: values.active === 'on',
      pincodes: String(values.pincodes)
        .split(/[\s,;]+/)
        .filter(Boolean),
    }),
  );
  return (
    <form {...form.formProps} className="space-y-5">
      {form.formError && <Notice kind="error">{form.formError}</Notice>}
      <TextField label="Name" name="name" defaultValue={zone?.name} error={form.errors.name} />
      <TextAreaField
        label="Pincodes"
        name="pincodes"
        defaultValue={zone?.pincodes.join(', ')}
        hint="Separate them with commas, spaces or new lines."
        error={form.errors.pincodes}
      />
      <CheckboxField
        name="active"
        label="Deliver to this area"
        defaultChecked={zone?.active ?? true}
      />
      <Button type="submit" disabled={form.isSubmitting}>
        Save area
      </Button>
    </form>
  );
}

function Slots({ zone, canManage }: { zone: AdminZone; canManage: boolean }) {
  const [editing, setEditing] = useState<AdminSlot | 'new' | null>(null);
  return (
    <section aria-labelledby="slots-heading">
      <div className="flex items-center justify-between">
        <h2 id="slots-heading" className="text-lg font-semibold">
          Weekly slots
        </h2>
        {canManage && (
          <Button variant="outline" onClick={() => setEditing('new')}>
            Add slot
          </Button>
        )}
      </div>
      {zone.slots.length === 0 && (
        <p className="mt-3 text-muted-foreground">
          Customers cannot choose a time until you add one.
        </p>
      )}
      <ul className="mt-2 divide-y divide-border">
        {zone.slots.map((slot) => (
          <li key={slot.id} className="flex justify-between gap-4 py-4">
            <div>
              <h3 className="font-semibold">
                {slot.name}
                {!slot.active && <span className="font-normal text-muted-foreground"> (off)</span>}
              </h3>
              <p>
                {formatMinutes(slot.startMinute)} to {formatMinutes(slot.endMinute)},{' '}
                {slot.capacity} orders
              </p>
              <p className="text-sm text-muted-foreground">
                {slot.weekdays.length === 7
                  ? 'Every day'
                  : weekOrder
                      .filter((day) => slot.weekdays.includes(day))
                      .map((day) => weekdayNames[day])
                      .join(', ')}
                . Orders close at {formatMinutes(slot.cutoffMinute)},{' '}
                {slot.cutoffDaysBefore === 1
                  ? 'the day before'
                  : `${slot.cutoffDaysBefore} days before`}
                .
              </p>
            </div>
            {canManage && (
              <Button
                variant="ghost"
                className="px-0"
                aria-label={`Edit slot ${slot.name}`}
                onClick={() => setEditing(slot)}
              >
                Edit
              </Button>
            )}
          </li>
        ))}
      </ul>
      {editing && (
        <SlotDialog
          zoneId={zone.id}
          slot={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}

function SlotDialog({
  zoneId,
  slot,
  onClose,
}: {
  zoneId: string;
  slot: AdminSlot | null;
  onClose: () => void;
}) {
  const save = useSave();
  const form = useForm(
    slotInputSchema,
    async (values) => {
      if (slot) await save('PATCH', `/admin/slots/${slot.id}`, values);
      else await save('POST', `/admin/zones/${zoneId}/slots`, values);
      onClose();
    },
    (values, data) => ({
      name: values.name,
      startMinute: timeToMinutes(String(values.startMinute)),
      endMinute: timeToMinutes(String(values.endMinute)),
      cutoffMinute: timeToMinutes(String(values.cutoffMinute)),
      cutoffDaysBefore: toNumber(values.cutoffDaysBefore),
      capacity: toNumber(values.capacity),
      weekdays: data.getAll('weekdays').map(Number),
      active: values.active === 'on',
    }),
  );
  const { errors } = form;
  return (
    <Dialog title={slot ? `Edit slot ${slot.name}` : 'Add slot'} onClose={onClose}>
      <form {...form.formProps} className="space-y-4">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextField
          label="Name"
          name="name"
          defaultValue={slot?.name ?? 'Morning'}
          error={errors.name}
        />
        <div className="grid grid-cols-2 gap-4">
          <TextField
            label="From"
            name="startMinute"
            type="time"
            defaultValue={minutesToTime(slot?.startMinute ?? 360)}
            error={errors.startMinute}
          />
          <TextField
            label="To"
            name="endMinute"
            type="time"
            defaultValue={minutesToTime(slot?.endMinute ?? 480)}
            error={errors.endMinute}
          />
        </div>
        <fieldset>
          <legend className="text-sm font-medium">Days</legend>
          <div className="grid grid-cols-4 gap-x-3">
            {weekOrder.map((day) => (
              <CheckboxField
                key={day}
                name="weekdays"
                value={day}
                label={weekdayNames[day]}
                defaultChecked={slot?.weekdays.includes(day) ?? true}
              />
            ))}
          </div>
          {errors.weekdays && (
            <p className="text-sm font-medium text-destructive">{errors.weekdays}</p>
          )}
        </fieldset>
        <TextField
          label="Orders per day"
          name="capacity"
          inputMode="numeric"
          defaultValue={slot?.capacity ?? 50}
          error={errors.capacity}
        />
        <div className="grid grid-cols-2 gap-4">
          <TextField
            label="Orders close at"
            name="cutoffMinute"
            type="time"
            defaultValue={minutesToTime(slot?.cutoffMinute ?? 1260)}
            error={errors.cutoffMinute}
          />
          <TextField
            label="Days before"
            name="cutoffDaysBefore"
            type="number"
            min={1}
            max={7}
            defaultValue={slot?.cutoffDaysBefore ?? 1}
            error={errors.cutoffDaysBefore}
          />
        </div>
        <CheckboxField
          name="active"
          label="Offer this slot"
          defaultChecked={slot?.active ?? true}
        />
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Save slot
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

// ---- One-date changes ----

function Calendar({ zone }: { zone: AdminZone }) {
  const canEdit = hasPermission(useStaff().role, 'delivery.exceptions');
  const [editing, setEditing] = useState<{ slot: AdminSlot; date: string } | null>(null);
  const today = businessDate(new Date());
  const dates = Array.from({ length: CALENDAR_DAYS }, (_, i) => addDays(today, i));

  return (
    <section className="mt-12" aria-labelledby="calendar-heading">
      <h2 id="calendar-heading" className="text-lg font-semibold">
        Next 4 weeks
      </h2>
      <p className="mt-1 text-muted-foreground">
        {canEdit
          ? 'Choose a date to close a slot or change how many orders it takes that day.'
          : 'Dates that differ from the usual week are marked.'}
      </p>
      {zone.slots
        .filter((slot) => slot.active)
        .map((slot) => (
          <div key={slot.id} className="mt-6 overflow-x-auto">
            <h3 className="font-semibold">{slot.name}</h3>
            <ol className="mt-2 grid min-w-2xl grid-cols-7 border-t border-l border-border text-sm">
              {dates.map((date, index) => (
                <li
                  key={date}
                  className="border-r border-b border-border"
                  style={
                    index === 0
                      ? { gridColumnStart: weekOrder.indexOf(weekdayOf(date)) + 1 }
                      : undefined
                  }
                >
                  <DateCell
                    slot={slot}
                    date={date}
                    onEdit={canEdit ? () => setEditing({ slot, date }) : undefined}
                  />
                </li>
              ))}
            </ol>
          </div>
        ))}
      {editing && <DateDialog {...editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

function DateCell({
  slot,
  date,
  onEdit,
}: {
  slot: AdminSlot;
  date: string;
  onEdit: (() => void) | undefined;
}) {
  const exception = slot.exceptions.find((e) => e.date === date);
  const runs = slot.weekdays.includes(weekdayOf(date));
  const text = !runs
    ? 'No delivery'
    : exception?.closed
      ? 'Closed'
      : `${exception?.capacity ?? slot.capacity} orders`;
  const content = (
    <>
      <span className="block text-muted-foreground">{formatDate(date)}</span>
      <span
        className={cn(
          !runs && 'text-muted-foreground',
          runs && exception && 'font-semibold text-warning',
        )}
      >
        {text}
      </span>
      {runs && exception && <span className="block text-warning">Changed</span>}
    </>
  );
  if (!runs || !onEdit) return <div className="min-h-18 p-2">{content}</div>;
  return (
    <button
      type="button"
      aria-label={`${slot.name} on ${formatDate(date)}: ${text}${exception ? ' (changed)' : ''}`}
      onClick={onEdit}
      className="block min-h-18 w-full p-2 text-left hover:bg-primary/8 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
    >
      {content}
    </button>
  );
}

function DateDialog({
  slot,
  date,
  onClose,
}: {
  slot: AdminSlot;
  date: string;
  onClose: () => void;
}) {
  const save = useSave();
  const exception = slot.exceptions.find((e) => e.date === date);
  const [choice, setChoice] = useState(
    exception?.closed ? 'closed' : exception ? 'capacity' : 'usual',
  );
  const path = `/admin/slots/${slot.id}/exceptions/${date}`;
  const form = useForm(
    slotExceptionInputSchema.nullable(),
    async (values) => {
      if (values) await save('PUT', path, values);
      else await save('DELETE', path);
      onClose();
    },
    (values) =>
      choice === 'usual'
        ? null
        : {
            closed: choice === 'closed',
            capacity: choice === 'closed' ? null : toNumber(values.capacity),
          },
  );
  return (
    <Dialog title={`${slot.name} on ${formatDate(date)}`} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <SelectField
          label="On this date"
          value={choice}
          onChange={(event) => setChoice(event.target.value)}
        >
          <option value="usual">As usual, {slot.capacity} orders</option>
          <option value="closed">Closed</option>
          <option value="capacity">Different number of orders</option>
        </SelectField>
        {choice === 'capacity' && (
          <TextField
            label="Orders"
            name="capacity"
            inputMode="numeric"
            defaultValue={exception?.capacity ?? slot.capacity}
            error={form.errors.capacity}
          />
        )}
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Save date
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
