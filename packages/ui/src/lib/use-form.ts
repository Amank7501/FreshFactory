import { useState, type FormEvent } from 'react';
import type { z } from 'zod';
import { ApiError } from './api-client.js';

type Values = Record<string, unknown>;

/** Checks a form with the same schema the API uses, then shows any problem beside its field. */
export function useForm<S extends z.ZodType>(
  schema: S,
  onValid: (values: z.output<S>) => Promise<void>,
  prepare: (values: Values) => Values = (values) => values,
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
    for (const { path, message } of problems) {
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
    const result = schema.safeParse(prepare(Object.fromEntries(new FormData(form))));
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

  return { errors, formError, isSubmitting, formProps: { onSubmit, noValidate: true } };
}

export function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Something went wrong. Please try again.';
}
