import { livenessSchema, readinessSchema } from '@freshfactory/contracts';
import { useQuery } from '@tanstack/react-query';
import { CircleAlert, CircleCheck, LoaderCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiGet } from '../lib/api-client.js';
import { Button } from './button.js';

type State = 'checking' | 'working' | 'down';
const SLOW_AFTER_MS = 4000;

function StatusRow({ label, state }: { label: string; state: State }) {
  return (
    <li className="flex items-center justify-between py-4">
      <span className="font-medium">{label}</span>
      {state === 'checking' && (
        <span className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" /> Checking
        </span>
      )}
      {state === 'working' && (
        <span className="flex items-center gap-2 text-sm font-medium text-primary">
          <CircleCheck aria-hidden className="size-4" /> Working
        </span>
      )}
      {state === 'down' && (
        <span className="flex items-center gap-2 text-sm font-medium text-destructive">
          <CircleAlert aria-hidden className="size-4" /> Not reachable
        </span>
      )}
    </li>
  );
}

function SlowNotice() {
  const [isSlow, setIsSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return isSlow ? (
    <p className="text-sm text-warning">The server is waking up. This can take up to a minute.</p>
  ) : null;
}

export function SystemStatus() {
  const live = useQuery({
    queryKey: ['health', 'live'],
    queryFn: ({ signal }) => apiGet('/health/live', livenessSchema, signal),
    retry: false,
  });
  const ready = useQuery({
    queryKey: ['health', 'ready'],
    queryFn: ({ signal }) => apiGet('/health/ready', readinessSchema, signal),
    retry: false,
  });

  const stateOf = (query: { isFetching: boolean; isSuccess: boolean }): State =>
    query.isFetching ? 'checking' : query.isSuccess ? 'working' : 'down';
  const isChecking = live.isFetching || ready.isFetching;
  const hasProblem = !isChecking && (live.isError || ready.isError);

  return (
    <section aria-labelledby="status-heading">
      <h2 id="status-heading" className="text-lg font-semibold">
        System status
      </h2>
      <div aria-live="polite">
        <ul className="mt-2 divide-y divide-border border-y border-border">
          <StatusRow label="API" state={stateOf(live)} />
          <StatusRow label="Database" state={stateOf(ready)} />
        </ul>
        <div className="mt-4 min-h-5">
          {isChecking && <SlowNotice />}
          {hasProblem && (
            <p className="text-sm text-muted-foreground">
              Part of the system is not responding. Check that the API and database are running,
              then try again.
            </p>
          )}
        </div>
      </div>
      <Button
        variant="outline"
        className="mt-4"
        disabled={isChecking}
        onClick={() => {
          void live.refetch();
          void ready.refetch();
        }}
      >
        Check again
      </Button>
    </section>
  );
}
