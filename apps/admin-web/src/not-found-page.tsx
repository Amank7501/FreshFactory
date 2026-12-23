import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <main className="mx-auto max-w-lg px-5 py-12 sm:py-20">
      <h1 className="text-3xl font-bold tracking-tight">Page not found</h1>
      <p className="mt-3 text-muted-foreground">Check the address, or go back to the start.</p>
      <Link to="/" className="mt-6 inline-block py-2 font-semibold text-primary underline">
        Go to home
      </Link>
    </main>
  );
}
