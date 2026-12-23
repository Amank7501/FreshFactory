import { SystemStatus } from '@freshfactory/ui';

export function HomePage() {
  return (
    <main className="mx-auto max-w-lg px-5 py-12 sm:py-20">
      <h1 className="text-3xl font-bold tracking-tight">FreshFactory</h1>
      <p className="mt-3 mb-10 text-muted-foreground">
        Farm-sourced dairy, delivered to your home. Our shop is being built.
      </p>
      <SystemStatus />
    </main>
  );
}
