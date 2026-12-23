import { SystemStatus } from '@freshfactory/ui';

export function HomePage() {
  return (
    <main className="mx-auto max-w-lg px-5 py-12 sm:py-20">
      <h1 className="text-3xl font-bold tracking-tight">FreshFactory Operations</h1>
      <p className="mt-3 mb-10 text-muted-foreground">
        Orders, supply, quality and delivery will be managed here.
      </p>
      <SystemStatus />
    </main>
  );
}
