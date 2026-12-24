import {
  addResultSchema,
  businessDate,
  formatInstant,
  formatLimits,
  formatMeasure,
  milkQualitySchema,
  minutesToTime,
  parseMeasure,
  timeToMinutes,
  type Collection,
  type QualityResult,
  type QualityTest,
} from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  Dialog,
  LoadError,
  Notice,
  SelectField,
  TextAreaField,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { DialogButtons } from './dialog-buttons.js';
import { litres, minuteNow, useRefreshMilk } from './milk.js';
import { Section } from './section.js';

/** The extra tests of one collection, and where its milk went. */
export function MilkTests({
  collection,
  children,
}: {
  collection: Collection;
  children: ReactNode;
}) {
  const { id } = collection;
  const query = useQuery({
    queryKey: ['milk', 'quality', id],
    queryFn: ({ signal }) => apiGet(`/admin/collections/${id}/quality`, milkQualitySchema, signal),
  });
  if (query.isPending) return null;
  if (query.isError) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
  const { tests, results, batches, recalls } = query.data;
  return (
    <div className="mt-10 grid gap-10 lg:grid-cols-2">
      <Section title="Extra tests">
        <Results path={`/admin/collections/${id}/results`} tests={tests} results={results} />
      </Section>
      <Section title="Used in">
        {batches.length === 0 && <p className="text-muted-foreground">Not in any batch yet.</p>}
        <ul className="divide-y divide-border">
          {batches.map((batch) => (
            <li key={batch.id} className="py-2">
              <Link to={`/batches/${batch.id}`} className="font-semibold text-primary underline">
                {batch.number}
              </Link>
              , {litres(batch.quantityMl)}
            </li>
          ))}
        </ul>
        <RecallLinks recalls={recalls} />
        <div className="mt-4">{children}</div>
      </Section>
    </div>
  );
}

export function RecallLinks({ recalls }: { recalls: { id: string; number: string }[] }) {
  return recalls.map(({ id, number }) => (
    <p key={id} className="mt-2 text-destructive">
      Part of recall{' '}
      <Link to={`/recalls/${id}`} className="font-semibold underline">
        {number}
      </Link>
    </p>
  ));
}

const outcome = ({ value, unit, passed }: QualityResult) =>
  `${value === null ? '' : `${formatMeasure(value, unit)}, `}${passed ? 'passed' : 'failed'}`;

/** Newest first. A repeated test keeps the earlier result in the list. */
export function Results({
  path,
  tests,
  results,
}: {
  path: string;
  tests: QualityTest[];
  results: QualityResult[];
}) {
  const [isAdding, setIsAdding] = useState(false);
  return (
    <>
      {results.length === 0 && <p className="text-muted-foreground">No results yet.</p>}
      <ul className="divide-y divide-border">
        {[...results].reverse().map((result) => (
          <li key={result.id} className="py-3">
            <p>
              <span className="font-medium">{result.name}</span>:{' '}
              <span className={result.passed ? 'font-semibold' : 'font-semibold text-destructive'}>
                {outcome(result)}
              </span>
            </p>
            <p className="text-sm text-muted-foreground">
              {result.kind === 'NUMBER' && `Limit: ${formatLimits(result)}. `}
              {result.method}. {formatInstant(result.measuredAt)} by {result.tester}
              {result.lab && `, ${result.lab}`}
              {result.reportNumber && `, report ${result.reportNumber}`}. Recorded by{' '}
              {result.recordedBy}.
            </p>
            {result.reason && <p className="text-sm">Repeated because: {result.reason}</p>}
            {result.hasReport && (
              <a
                href={`/api/v1/admin/quality-results/${result.id}/report`}
                target="_blank"
                rel="noreferrer"
                className="text-sm font-semibold text-primary underline"
              >
                Open report
              </a>
            )}
          </li>
        ))}
      </ul>
      {tests.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">
          An Owner/Admin can add tests in Quality settings.
        </p>
      ) : (
        <Button variant="outline" className="mt-3" onClick={() => setIsAdding(true)}>
          Record a test
        </Button>
      )}
      {isAdding && (
        <ResultDialog
          path={path}
          tests={tests}
          results={results}
          onClose={() => setIsAdding(false)}
        />
      )}
    </>
  );
}

function ResultDialog({
  path,
  tests,
  results,
  onClose,
}: {
  path: string;
  tests: QualityTest[];
  results: QualityResult[];
  onClose: () => void;
}) {
  const refresh = useRefreshMilk();
  const [start] = useState(() => {
    const untested = tests.find(({ id }) => !results.some((r) => r.testId === id));
    return {
      requestKey: crypto.randomUUID(),
      date: businessDate(new Date()),
      minute: minuteNow(),
      testId: (untested ?? tests[0])!.id,
    };
  });
  const [testId, setTestId] = useState(start.testId);
  const [file, setFile] = useState<File | null>(null);
  const test = tests.find(({ id }) => id === testId)!;
  const isRepeat = results.some((result) => result.testId === testId);
  const form = useForm(
    addResultSchema,
    async (values) => {
      let body: unknown = values;
      if (file) {
        const data = new FormData();
        for (const [key, value] of Object.entries(values)) data.set(key, String(value ?? ''));
        data.set('file', file);
        body = data;
      }
      await apiSend('POST', path, body);
      await refresh();
      onClose();
    },
    (values) => ({
      ...values,
      requestKey: start.requestKey,
      value: values.value ? parseMeasure(String(values.value)) : null,
      minute: timeToMinutes(String(values.minute)),
    }),
  );
  const { errors } = form;
  return (
    <Dialog title="Record a test" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <SelectField
          label="Test"
          name="testId"
          value={testId}
          hint={test.method}
          onChange={(event) => setTestId(event.target.value)}
        >
          {tests.map(({ id, name, required }) => (
            <option key={id} value={id}>
              {name}
              {required ? '' : ' (not required)'}
            </option>
          ))}
        </SelectField>
        {test.kind === 'NUMBER' ? (
          <TextField
            key={testId}
            label={test.unit ? `Result in ${test.unit}` : 'Result'}
            name="value"
            inputMode="text"
            hint={`Limit: ${formatLimits(test)}`}
            error={errors.value}
          />
        ) : (
          <SelectField key={testId} label="Result" name="passed" error={errors.passed}>
            <option value="">Choose</option>
            <option value="true">Passed</option>
            <option value="false">Failed</option>
          </SelectField>
        )}
        <div className="grid grid-cols-2 gap-4">
          <TextField
            label="Tested on"
            name="date"
            type="date"
            defaultValue={start.date}
            error={errors.date}
          />
          <TextField
            label="Time"
            name="minute"
            type="time"
            defaultValue={minutesToTime(start.minute)}
            error={errors.minute}
          />
        </div>
        <TextField label="Tested by" name="tester" error={errors.tester} />
        <TextField label="Laboratory" name="lab" hint="Optional." error={errors.lab} />
        <TextField
          label="Report number"
          name="reportNumber"
          hint="Optional."
          error={errors.reportNumber}
        />
        <TextField
          label="Report"
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          className="py-2 text-sm"
          hint="Optional. PDF, JPG, PNG or WebP, up to 8 MB."
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
        />
        {isRepeat && (
          <TextAreaField
            label="Why is it repeated?"
            name="reason"
            hint="The earlier result stays in the records."
            error={errors.reason}
          />
        )}
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            {form.isSubmitting ? 'Saving' : 'Save result'}
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
