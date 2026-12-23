import { Button } from '@freshfactory/ui';
import { Minus, Plus } from 'lucide-react';

export function Quantity({
  label,
  value,
  max,
  onChange,
}: {
  label: string;
  value: number;
  max?: number;
  onChange: (value: number) => void;
}) {
  return (
    <div role="group" aria-label={`Quantity of ${label}`} className="flex items-center gap-1">
      <Button
        variant="outline"
        className="size-11 px-0"
        aria-label={value === 1 ? `Remove ${label}` : `One less ${label}`}
        onClick={() => onChange(value - 1)}
      >
        <Minus aria-hidden className="size-4" />
      </Button>
      <span aria-live="polite" className="w-8 text-center font-semibold">
        {value}
      </span>
      <Button
        variant="outline"
        className="size-11 px-0"
        aria-label={`One more ${label}`}
        disabled={max !== undefined && value >= max}
        onClick={() => onChange(value + 1)}
      >
        <Plus aria-hidden className="size-4" />
      </Button>
    </div>
  );
}
