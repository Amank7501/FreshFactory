import { farmerInputSchema, farmerSchema, type Farmer } from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  CheckboxField,
  LoadError,
  Loading,
  Notice,
  TextAreaField,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { useRefreshMilk } from '../milk.js';
import { decimalOrNull, toNumber } from '../numbers.js';

export function NewFarmerPage() {
  return (
    <>
      <h1 className="text-2xl font-bold">Add farmer</h1>
      <FarmerForm />
    </>
  );
}

export function EditFarmerPage() {
  const { id = '' } = useParams();
  const query = useQuery({
    queryKey: ['farmers', id],
    queryFn: ({ signal }) =>
      apiGet(`/admin/farmers/${encodeURIComponent(id)}`, farmerSchema, signal),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
  return (
    <>
      <h1 className="text-2xl font-bold">Change {query.data.name}</h1>
      <FarmerForm farmer={query.data} />
    </>
  );
}

function FarmerForm({ farmer }: { farmer?: Farmer }) {
  const navigate = useNavigate();
  const refresh = useRefreshMilk();
  const form = useForm(
    farmerInputSchema,
    async (values) => {
      let id = farmer?.id;
      if (id) await apiSend('PUT', `/admin/farmers/${id}`, values);
      else {
        id = z.object({ id: z.string() }).parse(await apiSend('POST', '/admin/farmers', values)).id;
      }
      await refresh();
      await navigate(`/farmers/${id}`, { replace: true });
    },
    (values) => ({
      ...values,
      cows: toNumber(values.cows),
      buffaloes: toNumber(values.buffaloes),
      dailySupplyMl: decimalOrNull(values.dailySupplyMl, 3),
      agreementFrom: values.agreementFrom || null,
      agreementUntil: values.agreementUntil || null,
      active: farmer ? values.active === 'on' : true,
    }),
  );
  const { errors } = form;
  return (
    <form {...form.formProps} className="mt-6 max-w-xl space-y-5">
      {form.formError && <Notice kind="error">{form.formError}</Notice>}
      <TextField label="Name" name="name" defaultValue={farmer?.name} error={errors.name} />
      <TextField
        label="Mobile number"
        name="phone"
        type="tel"
        defaultValue={farmer?.phone}
        error={errors.phone}
      />
      <TextField
        label="Farm name"
        name="farmName"
        defaultValue={farmer?.farmName}
        hint="Optional."
        error={errors.farmName}
      />
      <TextAreaField
        label="Farm location"
        name="location"
        rows={2}
        defaultValue={farmer?.location}
        error={errors.location}
      />
      <div className="grid gap-5 sm:grid-cols-3">
        <TextField
          label="Cows"
          name="cows"
          type="number"
          min={0}
          defaultValue={farmer?.cows ?? 0}
          error={errors.cows}
        />
        <TextField
          label="Buffaloes"
          name="buffaloes"
          type="number"
          min={0}
          defaultValue={farmer?.buffaloes ?? 0}
          error={errors.buffaloes}
        />
        <TextField
          label="Usual litres a day"
          name="dailySupplyMl"
          inputMode="decimal"
          defaultValue={farmer?.dailySupplyMl ? farmer.dailySupplyMl / 1000 : ''}
          hint="Optional."
          error={errors.dailySupplyMl}
        />
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField
          label="Agreement from"
          name="agreementFrom"
          type="date"
          defaultValue={farmer?.agreementFrom ?? ''}
          hint="Optional."
          error={errors.agreementFrom}
        />
        <TextField
          label="Agreement until"
          name="agreementUntil"
          type="date"
          defaultValue={farmer?.agreementUntil ?? ''}
          hint="Optional."
          error={errors.agreementUntil}
        />
      </div>
      <TextAreaField
        label="Notes"
        name="notes"
        defaultValue={farmer?.notes}
        hint="Optional. Do not write bank or identity numbers here."
        error={errors.notes}
      />
      {farmer && (
        <CheckboxField
          label="Active. An inactive farmer cannot bring new milk, but keeps all records and unpaid money."
          name="active"
          defaultChecked={farmer.active}
        />
      )}
      <div className="flex items-center gap-4">
        <Button type="submit" disabled={form.isSubmitting}>
          {farmer ? 'Save changes' : 'Add farmer'}
        </Button>
        <Link
          to={farmer ? `/farmers/${farmer.id}` : '/farmers'}
          className="text-sm font-semibold text-primary underline"
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}
