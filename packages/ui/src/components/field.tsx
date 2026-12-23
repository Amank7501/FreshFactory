import { useId, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../lib/cn.js';

const controlClass =
  'w-full rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 aria-invalid:border-destructive disabled:opacity-60';

interface FieldInfo {
  label: string;
  hint?: ReactNode;
  error?: string;
}

function FieldFrame({
  id,
  label,
  hint,
  error,
  children,
}: FieldInfo & { id: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      {children}
      {hint && !error && (
        <p id={`${id}-note`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-note`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

const describedBy = (id: string, { hint, error }: FieldInfo) => ({
  id,
  'aria-invalid': error ? true : undefined,
  'aria-describedby': hint || error ? `${id}-note` : undefined,
});

export function TextField({
  label,
  hint,
  error,
  className,
  ...props
}: FieldInfo & ComponentProps<'input'>) {
  const id = useId();
  const info = { label, hint, error };
  return (
    <FieldFrame id={id} {...info}>
      <input
        className={cn(controlClass, 'h-11', className)}
        {...props}
        {...describedBy(id, info)}
      />
    </FieldFrame>
  );
}

export function TextAreaField({
  label,
  hint,
  error,
  className,
  ...props
}: FieldInfo & ComponentProps<'textarea'>) {
  const id = useId();
  const info = { label, hint, error };
  return (
    <FieldFrame id={id} {...info}>
      <textarea
        rows={3}
        className={cn(controlClass, 'py-2', className)}
        {...props}
        {...describedBy(id, info)}
      />
    </FieldFrame>
  );
}

export function SelectField({
  label,
  hint,
  error,
  className,
  ...props
}: FieldInfo & ComponentProps<'select'>) {
  const id = useId();
  const info = { label, hint, error };
  return (
    <FieldFrame id={id} {...info}>
      <select
        className={cn(controlClass, 'h-11', className)}
        {...props}
        {...describedBy(id, info)}
      />
    </FieldFrame>
  );
}

export function CheckboxField({
  label,
  error,
  ...props
}: { label: ReactNode; error?: string } & Omit<ComponentProps<'input'>, 'type'>) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
        <input
          type="checkbox"
          className="size-5 shrink-0 accent-primary"
          {...props}
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-note` : undefined}
        />
        <span>{label}</span>
      </label>
      {error && (
        <p id={`${id}-note`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
