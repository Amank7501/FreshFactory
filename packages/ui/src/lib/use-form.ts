import { useState, type ChangeEvent, type FormEvent } from 'react';
import type { z } from 'zod';
import { ApiError } from './api-client.js';

type Values = Record<string, unknown>;

/** Checks a form with the same schema the API uses, then shows any problem beside its field. */
export function useForm<S extends z.ZodType>(
  schema: S,
  onValid: (values: z.output<S>) => Promise<void>,
  prepare: (values: Values, data: FormData) => Values | null = (values) => values,
) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const showProblems = (
    form: HTMLFormElement,
    problems: { path: string; message: string }[],
  ): void => {
    const next: Record<string, string> = {};
    let general: string | null = null;
    for (const { path: fullPath, message } of problems) {
      // A problem inside a list, such as pincodes.3, belongs to the list's own field.
      const path = fullPath.split('.')[0] ?? '';
      if (path && form.elements.namedItem(path)) next[path] ??= message;
      else general ??= message;
    }
    setErrors(next);
    setFormError(general);
    const first = form.elements.namedItem(Object.keys(next)[0] ?? '');
    if (first instanceof HTMLElement) first.focus();
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (isSubmitting) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const result = schema.safeParse(prepare(Object.fromEntries(data), data));
    if (!result.success) {
      showProblems(
        form,
        result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      );
      return;
    }

    setErrors({});
    setFormError(null);
    setIsSubmitting(true);
    try {
      await onValid(result.data);
    } catch (error) {
      if (error instanceof ApiError && error.details.length > 0) showProblems(form, error.details);
      else setFormError(messageOf(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  /** A message goes away once its field is changed. Sending checks everything again. */
  const onChange = ({ target }: ChangeEvent<HTMLFormElement>): void => {
    const { name } = target as unknown as HTMLInputElement;
    if (!errors[name]) return;
    setErrors(Object.fromEntries(Object.entries(errors).filter(([field]) => field !== name)));
  };

  return { errors, formError, isSubmitting, formProps: { onSubmit, onChange, noValidate: true } };
}

export function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Something went wrong. Please try again.';
}
