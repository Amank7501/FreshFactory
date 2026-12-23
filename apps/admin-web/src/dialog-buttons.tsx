import { Button } from '@freshfactory/ui';
import type { ReactNode } from 'react';

export function DialogButtons({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <div className="flex justify-end gap-3">
      <Button variant="outline" onClick={onClose}>
        Cancel
      </Button>
      {children}
    </div>
  );
}
