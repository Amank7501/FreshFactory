import { messageOf } from '../lib/use-form.js';
import { Button } from './button.js';
import { Notice } from './notice.js';

export function Loading() {
  return (
    <p role="status" className="py-10 text-muted-foreground">
      Loading
    </p>
  );
}

export function LoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div className="space-y-4 py-6">
      <Notice kind="error">{messageOf(error)}</Notice>
      <Button variant="outline" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
