import {
  adminProductSchema,
  categoryInputSchema,
  categorySchema,
  formatPaise,
  formatQuantity,
  hasPermission,
  listOf,
  productStatusLabels,
  type Category,
} from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  buttonVariants,
  CheckboxField,
  Dialog,
  LoadError,
  Loading,
  Notice,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { DialogButtons } from '../dialog-buttons.js';
import { useStaff } from '../session.js';

export const categoriesKey = ['categories'];
export const productsKey = ['products'];

export const useCategories = () =>
  useQuery({
    queryKey: categoriesKey,
    queryFn: ({ signal }) => apiGet('/admin/categories', listOf(categorySchema), signal),
  });

export function ProductsPage() {
  const canManage = hasPermission(useStaff().role, 'catalogue.manage');
  const categories = useCategories();
  const products = useQuery({
    queryKey: productsKey,
    queryFn: ({ signal }) => apiGet('/admin/products', listOf(adminProductSchema), signal),
  });
  const [editing, setEditing] = useState<Category | 'new' | null>(null);

  if (products.isPending || categories.isPending) return <Loading />;
  if (products.isError || categories.isError) {
    return (
      <LoadError
        error={products.error ?? categories.error}
        onRetry={() => {
          void products.refetch();
          void categories.refetch();
        }}
      />
    );
  }
  const categoryName = new Map(categories.data.items.map((c) => [c.id, c.name]));
  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Products</h1>
        {canManage && categories.data.items.length > 0 && (
          <Link to="/products/new" className={buttonVariants()}>
            Add product
          </Link>
        )}
      </div>
      {products.data.items.length === 0 ? (
        <p className="mt-6 text-muted-foreground">
          {categories.data.items.length === 0
            ? 'No products yet. Add a category first, such as Milk.'
            : 'No products yet.'}
        </p>
      ) : (
        <div className="mt-6 overflow-x-auto">
          <table className="w-full min-w-xl text-left text-sm">
            <thead className="border-b border-border text-muted-foreground">
              <tr>
                <th className="py-3 pr-4 font-medium">Product</th>
                <th className="py-3 pr-4 font-medium">Packs and prices</th>
                <th className="py-3 pr-4 font-medium">Daily limit</th>
                <th className="py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {products.data.items.map((product) => (
                <tr key={product.id} className="align-top">
                  <td className="py-3 pr-4">
                    <Link
                      to={`/products/${product.id}`}
                      className="font-semibold text-primary underline"
                    >
                      {product.name}
                    </Link>
                    <span className="block text-muted-foreground">
                      {categoryName.get(product.categoryId)}
                    </span>
                  </td>
                  <td className="py-3 pr-4">
                    {product.variants
                      .filter((v) => v.active)
                      .map((v) => (
                        <span key={v.id} className="block">
                          {formatQuantity(v.size, product.unit)},{' '}
                          {v.currentPricePaise === null
                            ? 'no price'
                            : formatPaise(v.currentPricePaise)}
                        </span>
                      ))}
                  </td>
                  <td className="py-3 pr-4">
                    {product.dailyLimit === null
                      ? 'No limit'
                      : formatQuantity(product.dailyLimit, product.unit)}
                  </td>
                  <td className="py-3">{productStatusLabels[product.status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <section className="mt-12 max-w-lg" aria-labelledby="categories-heading">
        <div className="flex items-center justify-between">
          <h2 id="categories-heading" className="text-lg font-semibold">
            Categories
          </h2>
          {canManage && (
            <Button variant="outline" onClick={() => setEditing('new')}>
              Add category
            </Button>
          )}
        </div>
        <ul className="mt-3 divide-y divide-border border-y border-border">
          {categories.data.items.map((category) => (
            <li key={category.id} className="flex min-h-11 items-center justify-between py-1">
              <span>
                {category.name}
                {!category.active && <span className="text-muted-foreground"> (hidden)</span>}
              </span>
              {canManage && (
                <Button
                  variant="ghost"
                  className="px-0"
                  aria-label={`Edit category ${category.name}`}
                  onClick={() => setEditing(category)}
                >
                  Edit
                </Button>
              )}
            </li>
          ))}
        </ul>
      </section>
      {editing && (
        <CategoryDialog
          category={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

function CategoryDialog({ category, onClose }: { category: Category | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const form = useForm(
    categoryInputSchema,
    async (values) => {
      if (category) await apiSend('PATCH', `/admin/categories/${category.id}`, values);
      else await apiSend('POST', '/admin/categories', values);
      await queryClient.invalidateQueries({ queryKey: categoriesKey });
      onClose();
    },
    (values) => ({ ...values, active: values.active === 'on' }),
  );
  return (
    <Dialog title={category ? 'Edit category' : 'Add category'} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextField
          label="Name"
          name="name"
          defaultValue={category?.name}
          error={form.errors.name}
        />
        <TextField
          label="Order"
          name="sortOrder"
          type="number"
          min={0}
          defaultValue={category?.sortOrder ?? 0}
          hint="Lower numbers come first."
          error={form.errors.sortOrder}
        />
        <CheckboxField
          name="active"
          label="Show this category to customers"
          defaultChecked={category?.active ?? true}
        />
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Save category
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
