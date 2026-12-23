import {
  adminProductSchema,
  addDays,
  businessDate,
  businessInstant,
  createPriceSchema,
  createProductSchema,
  createVariantSchema,
  dailyLimitSchema,
  dateSchema,
  formatDate,
  formatInstant,
  formatPaise,
  formatQuantity,
  hasPermission,
  imageAltSchema,
  measureLabels,
  milkFigureSchema,
  productInputSchema,
  productStatusLabels,
  productUnitLabels,
  productUnits,
  rupeesToPaise,
  timeToMinutes,
  type AdminProduct,
  type ProductUnit,
} from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  Dialog,
  LoadError,
  Loading,
  messageOf,
  Notice,
  SelectField,
  TextAreaField,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { DialogButtons } from '../dialog-buttons.js';
import { toNumber } from '../numbers.js';
import { useStaff } from '../session.js';
import { productsKey, useCategories } from './products.js';

type Variant = AdminProduct['variants'][number];

/** Every change returns the whole product, so the page always shows what was really saved. */
function useSave(id: string) {
  const queryClient = useQueryClient();
  return async (...request: Parameters<typeof apiSend>) => {
    const product = adminProductSchema.parse(await apiSend(...request));
    queryClient.setQueryData([...productsKey, id], product);
    void queryClient.invalidateQueries({ queryKey: productsKey, exact: true });
  };
}
type Save = ReturnType<typeof useSave>;

export function NewProductPage() {
  const navigate = useNavigate();
  const form = useForm(createProductSchema, async (values) => {
    const { id } = adminProductSchema.parse(await apiSend('POST', '/admin/products', values));
    await navigate(`/products/${id}`, { replace: true });
  });
  return (
    <div className="max-w-xl">
      <h1 className="text-2xl font-bold">Add product</h1>
      <form {...form.formProps} className="mt-6 space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <DetailFields errors={form.errors} />
        <SelectField
          label="Measured in"
          name="unit"
          defaultValue="ML"
          hint="Pack sizes and daily limits use this. It cannot be changed later."
          error={form.errors.unit}
        >
          {productUnits.map((unit) => (
            <option key={unit} value={unit}>
              {productUnitLabels[unit]}
            </option>
          ))}
        </SelectField>
        <Button type="submit" disabled={form.isSubmitting}>
          Save as draft
        </Button>
      </form>
    </div>
  );
}

function DetailFields({
  product,
  errors,
}: {
  product?: AdminProduct;
  errors: Record<string, string>;
}) {
  const categories = useCategories();
  return (
    <>
      <TextField label="Name" name="name" defaultValue={product?.name} error={errors.name} />
      <SelectField
        key={categories.data ? 'ready' : 'loading'}
        label="Category"
        name="categoryId"
        defaultValue={product?.categoryId}
        error={errors.categoryId}
      >
        {categories.data?.items.map((category) => (
          <option key={category.id} value={category.id}>
            {category.name}
          </option>
        ))}
      </SelectField>
      <TextAreaField
        label="Description"
        name="description"
        defaultValue={product?.description}
        error={errors.description}
      />
      <TextAreaField
        label="Ingredients"
        name="ingredients"
        rows={2}
        defaultValue={product?.ingredients}
        error={errors.ingredients}
      />
      <TextAreaField
        label="Storage"
        name="storage"
        rows={2}
        defaultValue={product?.storage}
        error={errors.storage}
      />
      <TextField
        label="Shelf life"
        name="shelfLife"
        defaultValue={product?.shelfLife}
        hint="Use only what your processor has confirmed."
        error={errors.shelfLife}
      />
      <TextField
        label="Order in the shop"
        name="sortOrder"
        type="number"
        min={0}
        defaultValue={product?.sortOrder ?? 0}
        hint="Lower numbers come first."
        error={errors.sortOrder}
      />
    </>
  );
}

export function ProductPage() {
  const { id = '' } = useParams();
  const query = useQuery({
    queryKey: [...productsKey, id],
    queryFn: ({ signal }) =>
      apiGet(`/admin/products/${encodeURIComponent(id)}`, adminProductSchema, signal),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
  return <ProductEditor key={id} product={query.data} />;
}

function ProductEditor({ product }: { product: AdminProduct }) {
  const { role } = useStaff();
  const canManage = hasPermission(role, 'catalogue.manage');
  const save = useSave(product.id);
  return (
    <>
      <Link to="/products" className="text-sm font-semibold text-primary underline">
        All products
      </Link>
      <Status product={product} canManage={canManage} save={save} />
      <div className="mt-8 grid gap-12 lg:grid-cols-2">
        <div className="space-y-12">
          <Packs product={product} canManage={canManage} save={save} />
          <Limits product={product} canEdit={hasPermission(role, 'catalogue.limits')} save={save} />
          {hasPermission(role, 'supply.plan') && <Milk product={product} save={save} />}
          <Photos product={product} canManage={canManage} save={save} />
        </div>
        {canManage ? (
          <Details product={product} save={save} />
        ) : (
          <ReadOnlyDetails product={product} />
        )}
      </div>
    </>
  );
}

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title}>
      <div className="flex min-h-11 items-center justify-between gap-4">
        <h2 className="text-lg font-semibold">{title}</h2>
        {action}
      </div>
      <div className="mt-2">{children}</div>
    </section>
  );
}

function Status({
  product,
  canManage,
  save,
}: {
  product: AdminProduct;
  canManage: boolean;
  save: Save;
}) {
  const change = useMutation({
    mutationFn: (status: AdminProduct['status']) =>
      save('PUT', `/admin/products/${product.id}/status`, { status }),
  });
  const isPublished = product.status === 'PUBLISHED';
  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{product.name}</h1>
          <p className="text-muted-foreground">{productStatusLabels[product.status]}</p>
        </div>
        {canManage && (
          <Button
            variant={isPublished ? 'outline' : 'default'}
            disabled={change.isPending}
            onClick={() => change.mutate(isPublished ? 'HIDDEN' : 'PUBLISHED')}
          >
            {isPublished ? 'Hide from customers' : 'Publish'}
          </Button>
        )}
      </div>
      {change.isError && (
        <div className="mt-4">
          <Notice kind="error">{messageOf(change.error)}</Notice>
        </div>
      )}
    </div>
  );
}

function Details({ product, save }: { product: AdminProduct; save: Save }) {
  const [saved, setSaved] = useState(false);
  const form = useForm(productInputSchema, async (values) => {
    setSaved(false);
    await save('PATCH', `/admin/products/${product.id}`, values);
    setSaved(true);
  });
  return (
    <Section title="Details">
      <form {...form.formProps} className="space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        {saved && <Notice>Details saved.</Notice>}
        <DetailFields product={product} errors={form.errors} />
        <Button type="submit" disabled={form.isSubmitting}>
          Save details
        </Button>
      </form>
    </Section>
  );
}

function ReadOnlyDetails({ product }: { product: AdminProduct }) {
  const facts = [
    ['Description', product.description],
    ['Ingredients', product.ingredients],
    ['Storage', product.storage],
    ['Shelf life', product.shelfLife],
  ];
  return (
    <Section title="Details">
      <dl className="space-y-4">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="font-medium">{label}</dt>
            <dd className="whitespace-pre-line text-muted-foreground">{value || 'Not added'}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

// ---- Packs and prices ----

function Packs({
  product,
  canManage,
  save,
}: {
  product: AdminProduct;
  canManage: boolean;
  save: Save;
}) {
  const [isAdding, setIsAdding] = useState(false);
  const [pricing, setPricing] = useState<Variant | null>(null);
  const toggle = useMutation({
    mutationFn: (v: Variant) => save('PATCH', `/admin/variants/${v.id}`, { active: !v.active }),
  });
  const cancelPrice = useMutation({
    mutationFn: (id: string) => save('DELETE', `/admin/prices/${id}`),
  });
  const error = toggle.error ?? cancelPrice.error;
  return (
    <Section
      title="Packs and prices"
      action={
        canManage && (
          <Button variant="outline" onClick={() => setIsAdding(true)}>
            Add pack size
          </Button>
        )
      }
    >
      {error && <Notice kind="error">{messageOf(error)}</Notice>}
      {product.variants.length === 0 && (
        <p className="text-muted-foreground">Add a pack size and price before publishing.</p>
      )}
      <ul className="divide-y divide-border">
        {product.variants.map((variant) => {
          const size = formatQuantity(variant.size, product.unit);
          // Newest first, so the first one that has started is the current price.
          const current = variant.prices.findIndex((p) => new Date(p.startsAt) <= new Date());
          const future = variant.prices.slice(0, current === -1 ? undefined : current);
          const past = current === -1 ? [] : variant.prices.slice(current + 1);
          return (
            <li key={variant.id} className="py-4">
              <div className="flex justify-between gap-4">
                <div>
                  <h3 className="font-semibold">
                    {size}
                    {!variant.active && (
                      <span className="font-normal text-muted-foreground"> (hidden)</span>
                    )}
                  </h3>
                  <p className="text-sm text-muted-foreground">SKU {variant.sku}</p>
                </div>
                <p className="font-semibold">
                  {variant.currentPricePaise === null
                    ? 'No price'
                    : formatPaise(variant.currentPricePaise)}
                </p>
              </div>
              {future.map((price) => (
                <p key={price.id} className="flex items-center gap-3 text-sm">
                  {formatPaise(price.pricePaise)} from {formatInstant(price.startsAt)}
                  {canManage && (
                    <Button
                      variant="ghost"
                      className="px-0"
                      aria-label={`Cancel future price of ${size}`}
                      disabled={cancelPrice.isPending}
                      onClick={() => cancelPrice.mutate(price.id)}
                    >
                      Cancel
                    </Button>
                  )}
                </p>
              ))}
              {past.length > 0 && (
                <details className="mt-1 text-sm text-muted-foreground">
                  <summary className="cursor-pointer py-1">Earlier prices</summary>
                  <ul>
                    {past.map((price) => (
                      <li key={price.id}>
                        {formatPaise(price.pricePaise)} from {formatInstant(price.startsAt)}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {canManage && (
                <div className="flex gap-5">
                  <Button
                    variant="ghost"
                    className="px-0"
                    aria-label={`Set price of ${size}`}
                    onClick={() => setPricing(variant)}
                  >
                    Set price
                  </Button>
                  <Button
                    variant="ghost"
                    className="px-0"
                    aria-label={`${variant.active ? 'Hide' : 'Show'} ${size}`}
                    disabled={toggle.isPending}
                    onClick={() => toggle.mutate(variant)}
                  >
                    {variant.active ? 'Hide' : 'Show'}
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {isAdding && <PackDialog product={product} save={save} onClose={() => setIsAdding(false)} />}
      {pricing && (
        <PriceDialog
          variant={pricing}
          size={formatQuantity(pricing.size, product.unit)}
          save={save}
          onClose={() => setPricing(null)}
        />
      )}
    </Section>
  );
}

const unitHint: Record<ProductUnit, string> = {
  ML: 'In millilitres. 1 litre is 1000.',
  G: 'In grams. 1 kg is 1000.',
  PIECE: 'Number of pieces.',
};

function PackDialog({
  product,
  save,
  onClose,
}: {
  product: AdminProduct;
  save: Save;
  onClose: () => void;
}) {
  const form = useForm(createVariantSchema, async (values) => {
    await save('POST', `/admin/products/${product.id}/variants`, values);
    onClose();
  });
  return (
    <Dialog title="Add pack size" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextField
          label="Size"
          name="size"
          inputMode="numeric"
          hint={unitHint[product.unit]}
          error={form.errors.size}
        />
        <TextField
          label="SKU"
          name="sku"
          hint="Your own short code, such as MILK-500."
          error={form.errors.sku}
        />
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Add pack
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

function PriceDialog({
  variant,
  size,
  save,
  onClose,
}: {
  variant: Variant;
  size: string;
  save: Save;
  onClose: () => void;
}) {
  const [isLater, setIsLater] = useState(false);
  const form = useForm(
    createPriceSchema,
    async (values) => {
      await save('POST', `/admin/variants/${variant.id}/prices`, values);
      onClose();
    },
    ({ pricePaise, startsAt }) => {
      const [date = '', time = ''] = String(startsAt ?? '').split('T');
      const minutes = timeToMinutes(time);
      return {
        pricePaise: rupeesToPaise(String(pricePaise)),
        // The time is India time, whatever the time zone of this computer.
        startsAt: !isLater
          ? null
          : dateSchema.safeParse(date).success && !Number.isNaN(minutes)
            ? businessInstant(date, minutes).toISOString()
            : '',
      };
    },
  );
  return (
    <Dialog title={`Set price of ${size}`} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextField
          label="Price in rupees"
          name="pricePaise"
          inputMode="decimal"
          hint="The final price, including any tax."
          error={form.errors.pricePaise}
        />
        <SelectField
          label="Starts"
          value={isLater ? 'later' : 'now'}
          onChange={(event) => setIsLater(event.target.value === 'later')}
        >
          <option value="now">Now</option>
          <option value="later">At a later time</option>
        </SelectField>
        {isLater && (
          <TextField
            label="Date and time in India"
            name="startsAt"
            type="datetime-local"
            defaultValue={`${addDays(businessDate(new Date()), 1)}T00:00`}
            error={form.errors.startsAt}
          />
        )}
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Save price
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

// ---- Daily limits ----

const readLimit = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? null : toNumber(value);

function Limits({
  product,
  canEdit,
  save,
}: {
  product: AdminProduct;
  canEdit: boolean;
  save: Save;
}) {
  const [editing, setEditing] = useState<'usual' | 'date' | null>(null);
  const remove = useMutation({
    mutationFn: (date: string) =>
      save('PUT', `/admin/products/${product.id}/daily-limits/${date}`, { limit: null }),
  });
  const show = (limit: number | null) =>
    limit === null
      ? 'No limit'
      : limit === 0
        ? 'Not available'
        : formatQuantity(limit, product.unit);
  return (
    <Section
      title="Daily limit"
      action={
        canEdit && (
          <Button variant="outline" onClick={() => setEditing('usual')}>
            Change limit
          </Button>
        )
      }
    >
      <p>
        {product.dailyLimit === null
          ? 'No limit on any day'
          : `${show(product.dailyLimit)} a day, across all pack sizes`}
      </p>
      {remove.isError && <Notice kind="error">{messageOf(remove.error)}</Notice>}
      <ul className="mt-2 divide-y divide-border">
        {product.dateLimits.map(({ date, limit }) => (
          <li key={date} className="flex min-h-11 items-center justify-between text-sm">
            <span>
              {formatDate(date)}: {show(limit)}
            </span>
            {canEdit && (
              <Button
                variant="ghost"
                className="px-0"
                aria-label={`Remove limit for ${formatDate(date)}`}
                disabled={remove.isPending}
                onClick={() => remove.mutate(date)}
              >
                Remove
              </Button>
            )}
          </li>
        ))}
      </ul>
      {canEdit && (
        <Button variant="ghost" className="px-0" onClick={() => setEditing('date')}>
          Change one date
        </Button>
      )}
      {editing && (
        <LimitDialog
          product={product}
          forDate={editing === 'date'}
          save={save}
          onClose={() => setEditing(null)}
        />
      )}
    </Section>
  );
}

function LimitDialog({
  product,
  forDate,
  save,
  onClose,
}: {
  product: AdminProduct;
  forDate: boolean;
  save: Save;
  onClose: () => void;
}) {
  const schema = forDate
    ? dailyLimitSchema.extend({ date: dateSchema, limit: dailyLimitSchema.shape.limit.unwrap() })
    : dailyLimitSchema;
  const form = useForm(
    schema,
    async (values) => {
      const base = `/admin/products/${product.id}`;
      const path = 'date' in values ? `daily-limits/${String(values.date)}` : 'daily-limit';
      await save('PUT', `${base}/${path}`, { limit: values.limit });
      onClose();
    },
    (values) => ({ ...values, limit: forDate ? toNumber(values.limit) : readLimit(values.limit) }),
  );
  const today = businessDate(new Date());
  return (
    <Dialog title={forDate ? 'Limit for one date' : 'Usual daily limit'} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        {forDate && (
          <TextField
            label="Date"
            name="date"
            type="date"
            min={today}
            defaultValue={addDays(today, 1)}
            error={form.errors.date}
          />
        )}
        <TextField
          label="Limit"
          name="limit"
          inputMode="numeric"
          defaultValue={forDate ? undefined : (product.dailyLimit ?? '')}
          hint={`${unitHint[product.unit]} ${forDate ? 'Enter 0 to stop orders for this date.' : 'Leave empty for no limit.'}`}
          error={form.errors.limit}
        />
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Save limit
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

// ---- Milk ----

function Milk({ product, save }: { product: AdminProduct; save: Save }) {
  const [isEditing, setIsEditing] = useState(false);
  const { milkMlPerMeasure, unit } = product;
  const close = () => setIsEditing(false);
  return (
    <Section
      title="Milk needed"
      action={
        <Button variant="outline" onClick={() => setIsEditing(true)}>
          Change milk
        </Button>
      }
    >
      <p>
        {milkMlPerMeasure === null
          ? 'Not set, so demand cannot show the milk for this product'
          : `${formatQuantity(milkMlPerMeasure, 'ML')} of milk for 1 ${measureLabels[unit]}`}
      </p>
      {isEditing && <MilkDialog product={product} save={save} onClose={close} />}
    </Section>
  );
}

function MilkDialog({
  product,
  save,
  onClose,
}: {
  product: AdminProduct;
  save: Save;
  onClose: () => void;
}) {
  const form = useForm(
    milkFigureSchema,
    async (values) => {
      await save('PUT', `/admin/products/${product.id}/milk`, values);
      onClose();
    },
    (values) => ({ milkMlPerMeasure: readLimit(values.milkMlPerMeasure) }),
  );
  return (
    <Dialog title="Milk needed" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextField
          label={`Millilitres of milk for 1 ${measureLabels[product.unit]}`}
          name="milkMlPerMeasure"
          inputMode="numeric"
          defaultValue={product.milkMlPerMeasure ?? ''}
          hint="1 litre is 1000. Leave empty if unknown. Ask your processor for the figure."
          error={form.errors.milkMlPerMeasure}
        />
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Save milk
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

// ---- Photos ----

function Photos({
  product,
  canManage,
  save,
}: {
  product: AdminProduct;
  canManage: boolean;
  save: Save;
}) {
  const [isAdding, setIsAdding] = useState(false);
  const remove = useMutation({
    mutationFn: (id: string) => save('DELETE', `/admin/images/${id}`),
  });
  return (
    <Section
      title="Photos"
      action={
        canManage && (
          <Button variant="outline" onClick={() => setIsAdding(true)}>
            Add photo
          </Button>
        )
      }
    >
      {remove.isError && <Notice kind="error">{messageOf(remove.error)}</Notice>}
      {product.images.length === 0 && <p className="text-muted-foreground">No photos yet.</p>}
      <ul className="grid grid-cols-3 gap-4">
        {product.images.map((image) => (
          <li key={image.id}>
            <img
              src={image.url}
              alt={image.alt}
              className="aspect-square w-full rounded-lg object-cover"
            />
            {canManage && (
              <Button
                variant="ghost"
                className="px-0"
                aria-label={`Remove photo: ${image.alt}`}
                disabled={remove.isPending}
                onClick={() => remove.mutate(image.id)}
              >
                Remove
              </Button>
            )}
          </li>
        ))}
      </ul>
      {isAdding && <PhotoDialog product={product} save={save} onClose={() => setIsAdding(false)} />}
    </Section>
  );
}

function PhotoDialog({
  product,
  save,
  onClose,
}: {
  product: AdminProduct;
  save: Save;
  onClose: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string>();
  const form = useForm(imageAltSchema, async ({ alt }) => {
    if (!file) {
      setFileError('Choose a photo.');
      return;
    }
    const body = new FormData();
    body.set('alt', alt);
    body.set('file', file);
    await save('POST', `/admin/products/${product.id}/images`, body);
    onClose();
  });
  return (
    <Dialog title="Add photo" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextField
          label="Photo"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="py-2 text-sm"
          hint="JPG, PNG or WebP, up to 8 MB."
          error={fileError}
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            setFileError(undefined);
          }}
        />
        <TextField
          label="Description"
          name="alt"
          hint="What the photo shows, for people who cannot see it."
          error={form.errors.alt}
        />
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            {form.isSubmitting ? 'Uploading' : 'Upload photo'}
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
