import {
  businessDate,
  documentInputSchema,
  documentTypeLabels,
  documentTypes,
  farmerAccountSchema,
  farmerEntryLabels,
  farmerRateSchema,
  farmerSchema,
  formatFullDate,
  formatInstant,
  formatPaise,
  formatPercent,
  hasPermission,
  parseDecimal,
  paymentDetailsSchema,
  rateOn,
  rupeesToPaise,
  type Farmer,
  type FarmerDocument,
  type FarmerRate,
  type PaymentDetails,
} from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  buttonVariants,
  Dialog,
  LoadError,
  Loading,
  messageOf,
  Notice,
  SelectField,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { z } from 'zod';
import { Facts } from '../data-table.js';
import { DialogButtons } from '../dialog-buttons.js';
import { litres, useRefreshMilk } from '../milk.js';
import { Section } from '../section.js';
import { useStaff } from '../session.js';

export function FarmerPage() {
  const { id = '' } = useParams();
  const { role } = useStaff();
  const query = useQuery({
    queryKey: ['farmers', id],
    queryFn: ({ signal }) =>
      apiGet(`/admin/farmers/${encodeURIComponent(id)}`, farmerSchema, signal),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;

  const farmer = query.data;
  const dates = [farmer.agreementFrom, farmer.agreementUntil];
  return (
    <>
      <Link to="/farmers" className="text-sm font-semibold text-primary underline">
        All farmers
      </Link>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{farmer.name}</h1>
          <p className="text-muted-foreground">
            {[farmer.farmName, farmer.phone].filter(Boolean).join(', ')}
          </p>
        </div>
        {hasPermission(role, 'farmers.manage') && (
          <Link to={`/farmers/${id}/edit`} className={buttonVariants({ variant: 'outline' })}>
            Change
          </Link>
        )}
      </div>
      {!farmer.active && (
        <div className="mt-4">
          <Notice>This farmer is inactive, so no new milk can be recorded.</Notice>
        </div>
      )}
      <div className="mt-8 grid gap-10 lg:grid-cols-2">
        <Section title="Farm">
          <Facts
            items={[
              ['Location', farmer.location],
              ['Cows', farmer.cows],
              ['Buffaloes', farmer.buffaloes],
              [
                'Usual daily supply',
                farmer.dailySupplyMl === null ? 'Not set' : litres(farmer.dailySupplyMl),
              ],
              [
                'Agreement',
                dates.some(Boolean)
                  ? dates.map((date) => (date ? formatFullDate(date) : 'open')).join(' to ')
                  : 'Not set',
              ],
              ...(farmer.notes ? ([['Notes', farmer.notes]] as [string, string][]) : []),
            ]}
          />
          <Link
            to={`/collections?farmerId=${id}`}
            className="mt-3 inline-block font-semibold text-primary underline"
          >
            See milk collections
          </Link>
        </Section>
        {farmer.documents && <Documents farmerId={id} documents={farmer.documents} />}
        {hasPermission(role, 'settlements.prepare') && <Money farmerId={id} />}
        {hasPermission(role, 'farmers.payment') && <Payment farmer={farmer} />}
      </div>
    </>
  );
}

// ---- Documents ----

function Documents({ farmerId, documents }: { farmerId: string; documents: FarmerDocument[] }) {
  const refresh = useRefreshMilk();
  const [isAdding, setIsAdding] = useState(false);
  const [removing, setRemoving] = useState<FarmerDocument | null>(null);
  const [error, setError] = useState<string | null>(null);
  const path = `/admin/farmers/${farmerId}/documents`;
  const today = businessDate(new Date());
  const change = async (work: Promise<unknown>) => {
    setError(null);
    try {
      await work;
      await refresh();
    } catch (e) {
      setError(messageOf(e));
    }
  };
  return (
    <Section title="Documents">
      <p className="text-sm text-muted-foreground">
        Checked means that a staff member read it. The app does not confirm a licence with any
        authority.
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      {documents.length === 0 && <p className="mt-2">No documents yet.</p>}
      <ul className="mt-2 divide-y divide-border">
        {documents.map((document) => (
          <li key={document.id} className="py-3">
            <a
              href={`/api/v1${path}/${document.id}`}
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-primary underline"
            >
              {document.label}
            </a>
            {document.isPdf && ' (PDF)'}
            <p className="text-sm text-muted-foreground">
              {documentTypeLabels[document.type]}, added {formatInstant(document.uploadedAt)}
            </p>
            <p className="text-sm">
              {document.checkedBy ? `Checked by ${document.checkedBy}` : 'Not checked yet'}
              {document.expiresOn && (
                <span className={document.expiresOn < today ? 'text-destructive' : undefined}>
                  . {document.expiresOn < today ? 'Expired on' : 'Expires on'}{' '}
                  {formatFullDate(document.expiresOn)}
                </span>
              )}
            </p>
            <div className="flex gap-4">
              <Button
                variant="ghost"
                className="px-0"
                onClick={() =>
                  void change(
                    apiSend('PUT', `${path}/${document.id}/check`, {
                      checked: !document.checkedBy,
                    }),
                  )
                }
              >
                {document.checkedBy ? 'Mark as not checked' : 'Mark as checked'}
              </Button>
              <Button variant="ghost" className="px-0" onClick={() => setRemoving(document)}>
                Delete
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <Button variant="outline" className="mt-2" onClick={() => setIsAdding(true)}>
        Add document
      </Button>
      {isAdding && <DocumentDialog path={path} onClose={() => setIsAdding(false)} />}
      {removing && (
        <Dialog title={`Delete ${removing.label}?`} onClose={() => setRemoving(null)}>
          <p className="mb-5 text-muted-foreground">The file is deleted and cannot be restored.</p>
          <DialogButtons onClose={() => setRemoving(null)}>
            <Button
              variant="destructive"
              onClick={() => {
                setRemoving(null);
                void change(apiSend('DELETE', `${path}/${removing.id}`));
              }}
            >
              Delete
            </Button>
          </DialogButtons>
        </Dialog>
      )}
    </Section>
  );
}

function DocumentDialog({ path, onClose }: { path: string; onClose: () => void }) {
  const refresh = useRefreshMilk();
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string>();
  const form = useForm(documentInputSchema, async ({ type, label, expiresOn }) => {
    if (!file) {
      setFileError('Choose a file.');
      return;
    }
    const body = new FormData();
    body.set('type', type);
    body.set('label', label);
    body.set('expiresOn', expiresOn ?? '');
    body.set('file', file);
    await apiSend('POST', path, body);
    await refresh();
    onClose();
  });
  return (
    <Dialog title="Add document" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <SelectField label="Type" name="type" error={form.errors.type}>
          {documentTypes.map((type) => (
            <option key={type} value={type}>
              {documentTypeLabels[type]}
            </option>
          ))}
        </SelectField>
        <TextField label="Document name" name="label" error={form.errors.label} />
        <TextField
          label="File"
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          className="py-2 text-sm"
          hint="PDF, JPG, PNG or WebP, up to 8 MB. Please do not add identity cards."
          error={fileError}
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            setFileError(undefined);
          }}
        />
        <TextField
          label="Expires on"
          name="expiresOn"
          type="date"
          hint="Optional."
          error={form.errors.expiresOn}
        />
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            {form.isSubmitting ? 'Uploading' : 'Add document'}
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

// ---- Rates and money ----

function Money({ farmerId }: { farmerId: string }) {
  const canSetRates = hasPermission(useStaff().role, 'settlements.approve');
  const refresh = useRefreshMilk();
  const [isAdding, setIsAdding] = useState(false);
  const [removing, setRemoving] = useState<FarmerRate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const account = useQuery({
    queryKey: ['farmers', farmerId, 'account'],
    queryFn: ({ signal }) =>
      apiGet(`/admin/farmers/${encodeURIComponent(farmerId)}/account`, farmerAccountSchema, signal),
  });
  if (account.isPending) return <Loading />;
  if (account.isError)
    return <LoadError error={account.error} onRetry={() => void account.refetch()} />;
  const { owedPaise, entries, rates } = account.data;
  const current = rateOn(rates, businessDate(new Date()));
  const remove = async (startsOn: string) => {
    setRemoving(null);
    setError(null);
    try {
      await apiSend('DELETE', `/admin/farmers/${farmerId}/rates/${startsOn}`);
      await refresh();
    } catch (e) {
      setError(messageOf(e));
    }
  };
  return (
    <>
      <Section title="Rates">
        {error && <Notice kind="error">{error}</Notice>}
        {rates.length === 0 && (
          <p>No rate yet. Milk can be recorded, but not settled until a rate is set.</p>
        )}
        <ul className="divide-y divide-border">
          {rates.map((rate) => (
            <li key={rate.startsOn} className="flex items-start justify-between gap-4 py-3">
              <div>
                <p className="font-medium">
                  From {formatFullDate(rate.startsOn)}
                  {rate === current && ' (now)'}
                </p>
                <p className="text-sm text-muted-foreground">{describeRate(rate)}</p>
              </div>
              {canSetRates && (
                <Button variant="ghost" className="px-0" onClick={() => setRemoving(rate)}>
                  Delete
                </Button>
              )}
            </li>
          ))}
        </ul>
        {canSetRates && (
          <Button variant="outline" className="mt-2" onClick={() => setIsAdding(true)}>
            Set a rate
          </Button>
        )}
      </Section>
      <Section title="Money">
        <p>
          Approved and not paid yet: <strong>{formatPaise(owedPaise)}</strong>
        </p>
        <ul className="mt-2 divide-y divide-border">
          {entries.map((entry) => (
            <li key={entry.id} className="flex justify-between gap-4 py-2">
              <span>
                {farmerEntryLabels[entry.type]},{' '}
                <Link
                  to={`/settlements/${entry.settlement.id}`}
                  className="font-semibold text-primary underline"
                >
                  {entry.settlement.number}
                </Link>
                <span className="block text-sm text-muted-foreground">
                  {formatInstant(entry.at)}
                </span>
              </span>
              <span className="font-semibold tabular-nums">{formatPaise(entry.amountPaise)}</span>
            </li>
          ))}
        </ul>
        <Link
          to={`/settlements?farmerId=${farmerId}`}
          className="mt-2 inline-block font-semibold text-primary underline"
        >
          See settlements
        </Link>
      </Section>
      {isAdding && (
        <RateDialog farmerId={farmerId} current={current} onClose={() => setIsAdding(false)} />
      )}
      {removing && (
        <Dialog
          title={`Delete the rate from ${formatFullDate(removing.startsOn)}?`}
          onClose={() => setRemoving(null)}
        >
          <p className="mb-5 text-muted-foreground">
            Milk that is not settled yet uses the rate before it. Approved settlements do not
            change.
          </p>
          <DialogButtons onClose={() => setRemoving(null)}>
            <Button variant="destructive" onClick={() => void remove(removing.startsOn)}>
              Delete
            </Button>
          </DialogButtons>
        </Dialog>
      )}
    </>
  );
}

export function describeRate(rate: FarmerRate): string {
  const base = `${formatPaise(rate.basePaise)} a litre`;
  if (!rate.fatStepPaise && !rate.snfStepPaise) return `${base}, whatever the fat and SNF`;
  return `${base} at ${formatPercent(rate.standardFat)} fat and ${formatPercent(rate.standardSnf)} SNF. Each 0.1 of fat changes it by ${formatPaise(rate.fatStepPaise)}, and each 0.1 of SNF by ${formatPaise(rate.snfStepPaise)}`;
}

function RateDialog({
  farmerId,
  current,
  onClose,
}: {
  farmerId: string;
  current?: FarmerRate;
  onClose: () => void;
}) {
  const refresh = useRefreshMilk();
  const form = useForm(
    farmerRateSchema,
    async (values) => {
      await apiSend('PUT', `/admin/farmers/${farmerId}/rates`, values);
      await refresh();
      onClose();
    },
    (values) => ({
      startsOn: values.startsOn,
      basePaise: rupeesToPaise(String(values.basePaise)),
      standardFat: parseDecimal(String(values.standardFat), 2),
      standardSnf: parseDecimal(String(values.standardSnf), 2),
      fatStepPaise: rupeesToPaise(String(values.fatStepPaise)),
      snfStepPaise: rupeesToPaise(String(values.snfStepPaise)),
    }),
  );
  const field = (name: keyof FarmerRate, label: string, hint?: string) => (
    <TextField
      label={label}
      name={name}
      inputMode="decimal"
      defaultValue={current ? Number(current[name]) / 100 : ''}
      hint={hint}
      error={form.errors[name]}
    />
  );
  return (
    <Dialog title="Set a rate" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <p className="text-muted-foreground">
          It applies to milk collected from this date that is not settled yet. Approved settlements
          do not change.
        </p>
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextField
          label="From"
          name="startsOn"
          type="date"
          defaultValue={businessDate(new Date())}
          hint="A rate with the same date is replaced."
          error={form.errors.startsOn}
        />
        {field('basePaise', 'Price per litre in rupees')}
        <div className="grid grid-cols-2 gap-4">
          {field('standardFat', 'Standard fat in %')}
          {field('standardSnf', 'Standard SNF in %')}
        </div>
        {field('fatStepPaise', 'Rupees for each 0.1 of fat')}
        {field(
          'snfStepPaise',
          'Rupees for each 0.1 of SNF',
          'For one flat price, enter 0 for both fat and SNF.',
        )}
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Save rate
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

// ---- Payment details ----

const seenSchema = z.object({ details: paymentDetailsSchema.nullable() });

/** Loaded only when asked, because the API records every look. */
function Payment({ farmer }: { farmer: Farmer }) {
  const path = `/admin/farmers/${farmer.id}/payment-details`;
  const refresh = useRefreshMilk();
  const [details, setDetails] = useState<PaymentDetails | null>(null);
  const [isChanging, setIsChanging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const look = async () => {
    setError(null);
    try {
      setDetails((await apiGet(path, seenSchema)).details);
    } catch (e) {
      setError(messageOf(e));
    }
  };
  return (
    <Section title="Payment details">
      <p className="text-sm text-muted-foreground">
        Only an Owner/Admin can open these. The audit log records each time they are shown.
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      {!farmer.hasPaymentDetails && <p className="mt-2">Not entered yet.</p>}
      {details && (
        <div className="mt-2">
          <Facts
            items={
              details.method === 'BANK'
                ? [
                    ['Account name', details.accountName],
                    ['Account number', details.accountNumber],
                    ['IFSC', details.ifsc],
                  ]
                : [['UPI ID', details.upiId]]
            }
          />
        </div>
      )}
      <div className="mt-3 flex gap-3">
        {farmer.hasPaymentDetails &&
          (details ? (
            <Button variant="outline" onClick={() => setDetails(null)}>
              Hide
            </Button>
          ) : (
            <Button variant="outline" onClick={() => void look()}>
              Show
            </Button>
          ))}
        <Button variant="outline" onClick={() => setIsChanging(true)}>
          {farmer.hasPaymentDetails ? 'Replace' : 'Enter details'}
        </Button>
      </div>
      {isChanging && (
        <PaymentDialog
          path={path}
          onSaved={async () => {
            setDetails(null);
            await refresh();
          }}
          onClose={() => setIsChanging(false)}
        />
      )}
    </Section>
  );
}

function PaymentDialog({
  path,
  onSaved,
  onClose,
}: {
  path: string;
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const [method, setMethod] = useState<PaymentDetails['method']>('BANK');
  const form = useForm(paymentDetailsSchema, async (values) => {
    await apiSend('PUT', path, values);
    await onSaved();
    onClose();
  });
  const field = (name: string, label: string) => (
    <TextField key={name} label={label} name={name} autoComplete="off" error={form.errors[name]} />
  );
  return (
    <Dialog title="Payment details" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <SelectField
          label="Paid by"
          name="method"
          value={method}
          onChange={(event) => setMethod(event.target.value as PaymentDetails['method'])}
        >
          <option value="BANK">Bank transfer</option>
          <option value="UPI">UPI</option>
        </SelectField>
        {method === 'BANK'
          ? [
              field('accountName', 'Name on the account'),
              field('accountNumber', 'Account number'),
              field('ifsc', 'IFSC'),
            ]
          : field('upiId', 'UPI ID')}
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Save details
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
