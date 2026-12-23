import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <>
      <h1 className="text-2xl font-bold">Page not found</h1>
      <p className="mt-3 text-muted-foreground">Check the address, or go back to the start.</p>
      <Link to="/" className="mt-6 inline-block py-2 font-semibold text-primary underline">
        Go to home
      </Link>
    </>
  );
}
