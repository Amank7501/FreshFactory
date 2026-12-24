import {
  businessDate,
  createTestSchema,
  formatFullDate,
  formatLimits,
  formatTemperature,
  parseMeasure,
  processorInputSchema,
  processRuleSchema,
  testKindLabels,
  testKinds,
  testStageLabels,
  testStages,
  updateTestSchema,
  type Processor,
  type QualitySettings,
  type QualityTest,
  type TestKind,
  type TestStage,
} from '@freshfactory/contracts';
import {
  apiSend,
  Button,
  CheckboxField,
  Dialog,
  LoadError,
  Loading,
  Notice,
  SelectField,
  TextAreaField,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useState } from 'react';
import { asDecimal, useQualitySettings } from '../batches.js';
import { DialogButtons } from '../dialog-buttons.js';
import { useRefreshMilk } from '../milk.js';
import { decimalOrNull, toNumber } from '../numbers.js';
import { Section } from '../section.js';

type Product = QualitySettings['products'][number];
type Open =
  | { what: 'test'; test?: QualityTest }
  | { what: 'processor'; processor?: Processor }
  | { what: 'rule'; product: Product };

export function QualitySettingsPage() {
  const settings = useQualitySettings();
  const [open, setOpen] = useState<Open | null>(null);
  if (settings.isPending) return <Loading />;
  if (settings.isError) {
    return <LoadError error={settings.error} onRetry={() => void settings.refetch()} />;
  }
  const { tests, processors, products } = settings.data;
  const today = businessDate(new Date());
  const close = () => setOpen(null);
  return (
    <>
      <h1 className="text-2xl font-bold">Quality settings</h1>
      <p className="mt-1 max-w-2xl text-muted-foreground">
        Get every value here from your processor or a food-safety professional. The app does not
        suggest any. Changes apply to new decisions, not to packs that are already released.
      </p>
      <div className="mt-8 max-w-3xl space-y-12">
        <Section title="Processing rules">
          <p className="text-sm text-muted-foreground">
            Packs of a product cannot be released before its rules are set.
          </p>
          <ul className="mt-2 divide-y divide-border">
            {products.map((product) => (
              <li key={product.id} className="flex items-start justify-between gap-4 py-3">
                <div>
                  <p className="font-medium">{product.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {product.rule
                      ? `Heat to at least ${formatTemperature(product.rule.minHeatTemperature)} for ${product.rule.minHoldSeconds} seconds, cool to ${formatTemperature(product.rule.maxCoolTemperature)} or less. Use within ${product.rule.shelfLifeDays} days of packing.`
                      : 'Not set yet'}
                  </p>
                </div>
                <Button
                  variant="outline"
                  aria-label={`Set rules for ${product.name}`}
                  onClick={() => setOpen({ what: 'rule', product })}
                >
                  {product.rule ? 'Change' : 'Set'}
                </Button>
              </li>
            ))}
          </ul>
        </Section>
        <Section title="Tests">
          <p className="text-sm text-muted-foreground">
            Temperature, fat and SNF of milk are set on the Collection page. Add any other test
            here.
          </p>
          <ul className="mt-2 divide-y divide-border">
            {tests.map((test) => (
              <li key={test.id} className="flex items-start justify-between gap-4 py-3">
                <div>
                  <p className="font-medium">
                    {test.name}
                    {!test.active && ' (not in use)'}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {testStageLabels[test.stage]}
                    {test.stage === 'BATCH' && `, ${test.product?.name ?? 'every product'}`}.{' '}
                    {test.kind === 'NUMBER'
                      ? `Limit: ${formatLimits(test)}`
                      : testKindLabels.PASS_FAIL}
                    . {test.required ? 'Required' : 'Not required'}. {test.method}
                  </p>
                </div>
                <Button
                  variant="outline"
                  aria-label={`Change ${test.name}`}
                  onClick={() => setOpen({ what: 'test', test })}
                >
                  Change
                </Button>
              </li>
            ))}
          </ul>
          <Button className="mt-3" onClick={() => setOpen({ what: 'test' })}>
            Add test
          </Button>
        </Section>
        <Section title="Processors">
          <ul className="divide-y divide-border">
            {processors.map((processor) => (
              <li key={processor.id} className="flex items-start justify-between gap-4 py-3">
                <div>
                  <p className="font-medium">
                    {processor.name}
                    {!processor.active && ' (not in use)'}
                  </p>
                  <p className="text-sm">
                    Licence {processor.licenceNumber},{' '}
                    <span
                      className={
                        processor.licenceExpiresOn < today ? 'text-destructive' : undefined
                      }
                    >
                      {processor.licenceExpiresOn < today ? 'expired on' : 'until'}{' '}
                      {formatFullDate(processor.licenceExpiresOn)}
                    </span>
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {processor.address}. {processor.contactName}, {processor.phone}
                  </p>
                </div>
                <Button
                  variant="outline"
                  aria-label={`Change ${processor.name}`}
                  onClick={() => setOpen({ what: 'processor', processor })}
                >
                  Change
                </Button>
              </li>
            ))}
          </ul>
          <Button className="mt-3" onClick={() => setOpen({ what: 'processor' })}>
            Add processor
          </Button>
        </Section>
      </div>
      {open?.what === 'rule' && <RuleDialog product={open.product} onClose={close} />}
      {open?.what === 'processor' && <ProcessorDialog processor={open.processor} onClose={close} />}
      {open?.what === 'test' &&
        (open.test ? (
          <ChangeTestDialog test={open.test} onClose={close} />
        ) : (
          <AddTestDialog products={products} onClose={close} />
        ))}
    </>
  );
}

function RuleDialog({ product, onClose }: { product: Product; onClose: () => void }) {
  const refresh = useRefreshMilk();
  const { rule } = product;
  const form = useForm(
    processRuleSchema,
    async (values) => {
      await apiSend('PUT', `/admin/process-rules/${product.id}`, values);
      await refresh();
      onClose();
    },
    (values) => ({
      minHeatTemperature: decimalOrNull(values.minHeatTemperature, 1),
      minHoldSeconds: toNumber(values.minHoldSeconds),
      maxCoolTemperature: decimalOrNull(values.maxCoolTemperature, 1),
      shelfLifeDays: toNumber(values.shelfLifeDays),
    }),
  );
  return (
    <Dialog title={`Rules for ${product.name}`} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <TextField
          label="Heat to at least, in °C"
          name="minHeatTemperature"
          inputMode="decimal"
          defaultValue={asDecimal(rule?.minHeatTemperature, 1)}
          error={form.errors.minHeatTemperature}
        />
        <TextField
          label="For at least, in seconds"
          name="minHoldSeconds"
          inputMode="numeric"
          defaultValue={rule?.minHoldSeconds}
          error={form.errors.minHoldSeconds}
        />
        <TextField
          label="Cool to at most, in °C"
          name="maxCoolTemperature"
          inputMode="decimal"
          defaultValue={asDecimal(rule?.maxCoolTemperature, 1)}
          error={form.errors.maxCoolTemperature}
        />
        <TextField
          label="Shelf life in days after packing"
          name="shelfLifeDays"
          inputMode="numeric"
          defaultValue={rule?.shelfLifeDays}
          error={form.errors.shelfLifeDays}
        />
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Save rules
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

function ProcessorDialog({ processor, onClose }: { processor?: Processor; onClose: () => void }) {
  const refresh = useRefreshMilk();
  const form = useForm(
    processorInputSchema,
    async (values) => {
      if (processor) await apiSend('PUT', `/admin/processors/${processor.id}`, values);
      else await apiSend('POST', '/admin/processors', values);
      await refresh();
      onClose();
    },
    (values) => ({ ...values, active: processor ? values.active === 'on' : true }),
  );
  const { errors } = form;
  return (
    <Dialog title={processor ? `Change ${processor.name}` : 'Add processor'} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <TextField label="Name" name="name" defaultValue={processor?.name} error={errors.name} />
        <TextAreaField
          label="Address"
          name="address"
          rows={2}
          defaultValue={processor?.address}
          error={errors.address}
        />
        <TextField
          label="Licence number"
          name="licenceNumber"
          defaultValue={processor?.licenceNumber}
          hint="The app does not check it with any authority."
          error={errors.licenceNumber}
        />
        <TextField
          label="Licence expires on"
          name="licenceExpiresOn"
          type="date"
          defaultValue={processor?.licenceExpiresOn}
          error={errors.licenceExpiresOn}
        />
        <TextField
          label="Contact person"
          name="contactName"
          defaultValue={processor?.contactName}
          error={errors.contactName}
        />
        <TextField
          label="Mobile number"
          name="phone"
          type="tel"
          defaultValue={processor?.phone}
          error={errors.phone}
        />
        {processor && (
          <CheckboxField label="In use" name="active" defaultChecked={processor.active} />
        )}
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Save processor
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

const measureOrNull = (value: unknown) =>
  typeof value === 'string' && value.trim() !== '' ? parseMeasure(value) : null;
const prepareTest = (values: Record<string, unknown>) => ({
  ...values,
  min: measureOrNull(values.min),
  max: measureOrNull(values.max),
  required: values.required === 'on',
});

function AddTestDialog({ products, onClose }: { products: Product[]; onClose: () => void }) {
  const refresh = useRefreshMilk();
  const [stage, setStage] = useState<TestStage>('BATCH');
  const [kind, setKind] = useState<TestKind>('NUMBER');
  const form = useForm(
    createTestSchema,
    async (values) => {
      await apiSend('POST', '/admin/quality-tests', values);
      await refresh();
      onClose();
    },
    (values) => ({
      ...prepareTest(values),
      stage,
      kind,
      productId: values.productId || null,
      active: true,
    }),
  );
  return (
    <Dialog title="Add test" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <SelectField
          label="For"
          value={stage}
          onChange={(event) => setStage(event.target.value as TestStage)}
        >
          {testStages.map((value) => (
            <option key={value} value={value}>
              {testStageLabels[value]}
            </option>
          ))}
        </SelectField>
        {stage === 'BATCH' && (
          <SelectField label="Product" name="productId" error={form.errors.productId}>
            <option value="">Every product</option>
            {products.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </SelectField>
        )}
        <SelectField
          label="The result is"
          value={kind}
          onChange={(event) => setKind(event.target.value as TestKind)}
        >
          {testKinds.map((value) => (
            <option key={value} value={value}>
              {testKindLabels[value]}
            </option>
          ))}
        </SelectField>
        {kind === 'NUMBER' && (
          <TextField
            label="Unit"
            name="unit"
            hint="Such as % or cfu/ml. It cannot change later."
            error={form.errors.unit}
          />
        )}
        <TestFields errors={form.errors} kind={kind} />
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Save test
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

function ChangeTestDialog({ test, onClose }: { test: QualityTest; onClose: () => void }) {
  const refresh = useRefreshMilk();
  const form = useForm(
    updateTestSchema,
    async (values) => {
      await apiSend('PUT', `/admin/quality-tests/${test.id}`, values);
      await refresh();
      onClose();
    },
    (values) => ({ ...prepareTest(values), active: values.active === 'on' }),
  );
  return (
    <Dialog title={`Change ${test.name}`} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <TestFields errors={form.errors} kind={test.kind} test={test} />
        <CheckboxField label="In use" name="active" defaultChecked={test.active} />
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Save test
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

function TestFields({
  errors,
  kind,
  test,
}: {
  errors: Record<string, string>;
  kind: TestKind;
  test?: QualityTest;
}) {
  return (
    <>
      <TextField label="Name" name="name" defaultValue={test?.name} error={errors.name} />
      <TextField
        label="How it is measured"
        name="method"
        defaultValue={test?.method}
        error={errors.method}
      />
      {kind === 'NUMBER' && (
        <div className="grid grid-cols-2 gap-4">
          <TextField
            label={`Lowest allowed${test?.unit ? `, ${test.unit}` : ''}`}
            name="min"
            defaultValue={asDecimal(test?.min, 3)}
            hint="Empty for none."
            error={errors.min}
          />
          <TextField
            label={`Highest allowed${test?.unit ? `, ${test.unit}` : ''}`}
            name="max"
            defaultValue={asDecimal(test?.max, 3)}
            hint="Empty for none."
            error={errors.max}
          />
        </div>
      )}
      <CheckboxField
        label="Required before milk is accepted or packs are released"
        name="required"
        defaultChecked={test?.required ?? true}
      />
    </>
  );
}
