import { Notice } from '@freshfactory/ui';

/** Placeholder. The real text must be written and reviewed before launch. */
export function LegalPage({ title }: { title: string }) {
  return (
    <>
      <h1 className="mb-6 text-2xl font-bold">{title}</h1>
      <Notice>
        Draft. The final text will be published before FreshFactory takes any orders, and you will
        be asked to accept it then.
      </Notice>
    </>
  );
}
